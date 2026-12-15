// Les lectures des secrets du 11.12.2026 (relevé sur le dépôt, choix de Julien). Un message est lu aussi comme un lecteur le
// voit autrement (commun/secrets.ts, lectures 1 à 9) ; une réponse en JSON est lue aussi, au relais, sur ses trois voies, pour
// ce qu'elle donne à lire (commun/coupes.ts, lectureReponse ; relais/src/borne.ts ; lectures 10 à 12). Chaque lecture ne fait
// qu'ajouter des secrets trouvés : des textes ordinaires du dépôt, des pages, des fils et des agendas ordinaires passent
// toujours. Les applications sont celles des faux serveurs (test/faux-modeles.js) : aucun compte réel.

import { env } from "cloudflare:test";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { lectureReponse, PROFONDEUR_REPONSE } from "../commun/coupes";
import { contientSecret, contientSecretLu } from "../commun/secrets";
import { BORNE_SECRETS, LECTURE_MAX, trouveCle } from "../passerelle/src/classes";
import { reponseBornee, valeurJson } from "../relais/src/borne";
import type { Magasin as VraiMagasin } from "../src/titulaire/magasin";
import { appel, dans, inscrire, journal, reglerConnexions as regler, viderJournaux } from "./c3-outils";
import { commeLInstance } from "./coupe-comme-instance";

type Json = Record<string, any>;

const V = "Tournesol-8841";
const E = "Sunflower-8841";
const J = (x: unknown) => JSON.stringify(x);

const trouves = (cas: string[]) => {
  for (const t of cas) expect(contientSecret(t), J(t)).toBe(true);
};
const ordinaires = (cas: string[]) => {
  for (const t of cas) expect(contientSecret(t), J(t)).toBe(false);
};
/** La borne du relais sur un texte de réponse : vidée pour un secret, ou rendue. */
const videes = (cas: string[]) => {
  for (const t of cas) expect(reponseBornee(t, false), t.slice(0, 160)).toEqual({ texte: "", erreur: false, secret: true });
};
const rendues = (cas: string[]) => {
  for (const t of cas) expect(reponseBornee(t, false), t.slice(0, 160)).toEqual({ texte: t, erreur: false });
};

/** Un texte riche de Notion : son texte à « text.content » et à « plain_text ». */
const riche = (texte: string) => ({ type: "text", text: { content: texte, link: null }, annotations: { bold: false }, plain_text: texte, href: null });
const paragraphe = (...morceaux: string[]) => ({
  object: "block", id: "0b5e7c1a-3d2f-4e8b-9a6c-1f2e3d4c5b61", has_children: false, type: "paragraph", paragraph: { rich_text: morceaux.map(riche) },
});
/** Les blocs d'un message de Slack : ses mots en morceaux « text ». */
const blocsSlack = (...morceaux: string[]) => [{ type: "rich_text", elements: [{ type: "rich_text_section", elements: morceaux.map((text) => ({ type: "text", text })) }] }];
/** Un message de Slack : son texte, et les mêmes mots dans ses blocs. */
const slack = (...morceaux: string[]) => ({ type: "message", user: "U02ABCDEF", ts: "1765443600.000100", text: morceaux.join(""), blocks: blocsSlack(...morceaux) });
/** Un paragraphe d'un document de traitement de texte, en morceaux « textRun ». */
const documentTexte = (...morceaux: string[]) => ({ body: { content: [{ paragraph: { elements: morceaux.map((content) => ({ textRun: { content } })) } }] } });
/** Un paragraphe d'un ticket, en morceaux « text » avec leurs marques. */
const ticket = (...morceaux: string[]) => ({ type: "doc", content: [{ type: "paragraph", content: morceaux.map((text, i) => ({ type: "text", text, ...(i ? { marks: [{ type: "strong" }] } : {}) })) }] });
/** Des listes et des objets emboîtés, `n` niveaux sous la racine. */
const imbrique = (n: number): unknown => (n === 0 ? { feuille: "x" } : n % 2 ? [imbrique(n - 1)] : { a: imbrique(n - 1) });

describe("les lectures d'un message (contientSecret)", () => {
  it("1. sans signes invisibles, les formes larges ramenées : un mot coupé par un signe sans chasse, un deux-points pleine chasse", () => {
    trouves([
      `mot de pa\u200Bsse : ${V}`, `md\u200Dp : chat123`, `mot de passe\uFF1A ${V}`,
      `pass\u00ADword: ${E}`, `pass\u2060word: ${E}`, `\uFF50\uFF41\uFF53\uFF53\uFF57\uFF4F\uFF52\uFF44: ${E}`,
    ]);
    ordinaires([`Le mot de pa\u200Bsse est trop court.`, `pass\u00ADword reset link sent`]);
  });

  it("2. les échappements décodés : entités, « \\u003a » et « \\x3a » écrits, « %3A », une ponctuation après une barre oblique inverse", () => {
    trouves([
      `mot de passe&#58; ${V}`, `mot de passe\\u003a ${V}`, `mot de passe \\: ${V}`,
      `password&#x3A; ${E}`, `password&colon; ${E}`, `password\\x3a ${E}`, `password%3A%20${E}`,
    ]);
    ordinaires([`Mot de passe&nbsp;: 12 signes au moins`, `Password&#58; at least 12 characters`, `Escape the colon as \\: in YAML`]);
  });

  it("3. le HTML rendu : chaque bloc et chaque cellule sur sa ligne, les balises retirées, sans les commentaires", () => {
    trouves([
      `<b>Mot de passe</b> : ${V}`, `<tr><td>Mot de passe</td><td>${V}</td></tr>`, `<div>Mot de<!-- x --> passe</div><div>${V}</div>`,
      `<label>Code PIN</label><span>4821</span>`, `<p>Password&nbsp;: ${E}</p>`, `<tr><th>Password</th><td>${E}</td></tr>`,
    ]);
    ordinaires([
      `<label>Mot de passe</label><input type="password">`, `<td>Mot de passe</td><td>Modifié le 11.12.2026</td>`,
      `<p>Forgot your <a href="/reset">password</a>?</p>`, `<tr><th>Password</th><td>Changed on 12/11/2026</td></tr>`,
    ]);
  });

  it("4. une ligne de tableau Markdown : chaque cellule sur sa ligne", () => {
    trouves([`| Mot de passe | ${V} |`, `| Code PIN | 4821 |`, `| Field | Value |\n|---|---|\n| Password | ${E} |`]);
    ordinaires([`| Mot de passe | 12 signes au moins |`, `| Champ | Règle |\n|---|---|\n| Mot de passe | 12 signes au moins |`, `| Password | Required |`]);
  });

  it("5. un élément de liste d'un seul mot rejoint la ligne d'avant, sans sa marque", () => {
    trouves([`Mot de passe :\n- ${V}`, `Mot de passe\n1. ${V}`, `Code PIN\n• 4821`, `Password:\n* ${E}`]);
    ordinaires([`Mot de passe :\n- 12 signes au moins`, `Mot de passe :\n- oublié`, `Password rules:\n- at least 12 characters`]);
  });

  it("6. une clé de mot de passe, de code PIN ou d'OTP lue comme son libellé, suivie de sa valeur", () => {
    trouves([
      `db_password: "${V}"`, `motDePasse = 'tournesol'`, `"Passwort": "${V}"`, `contrasena: "${V}"`, `"meetingPin": 482913`, `meeting_pin=482913`,
      `{"password": "${E}"}`, `:password => "${E}"`, `user-passcode: "4821"`, `"otp": "482913"`, `MYSQL_PWD=tournesol`, `export SMTP_PASSWORD=tournesol`,
      `PWD=${V}`, `user=lea&pwd=Soleil22`, `https://exemple.ch/login?user=lea&pwd=Soleil22`, `a=1&db_password=Soleil22`, `a=1&user_pin=482913`,
    ]);
    ordinaires([
      `{ password: motDePasse }`, `"has_password": true`, `"password": null`, `"password": "********"`, `"password": "[masqué]"`,
      `"pin_count": 2`, `"is_pinned": true`, `code_client`, `"password": "{{password}}"`, `"pin": "<pin>"`, `otp_length = 6`,
      `if (user.password == hash) return true;`,
      // Le répertoire courant d'un terminal.
      `PWD=/home/lea`, `OLDPWD=~/projets`, `SHELL=/bin/zsh\nPWD=/Users/lea/site\nHOME=/Users/lea`, `{"PWD": "/home/lea"}`,
      `process.env.PWD = "/home/lea"`, `export PWD=$HOME/projets`, `PWD=./src`,
      // Des lignes et des formes du dépôt : une interface, un alias de type, un corps de requête.
      `interface Compte {\n  email: string;\n  password: string;\n  pin?: number;\n}`,
      `type Entree = { email: string; password: string };`,
      `{ corps: { email: A.courriel, password: A.motDePasse } }`,
    ]);
  });

  it("6 bis. une clé citée qui finit par un mot de secret fort, espaces comprises, lue comme son libellé : par le message et par la borne", () => {
    const cles = ["mot de passe", "Mot de passe", "code PIN", "code secret", "Passwort", "contraseña", "Ihr Passwort", "code d’accès", "Mot de passe :"];
    const cas = cles.flatMap((k) => [`{"${k}": "${V}"}`, `{'${k}': '${V}'}`]);
    cas.push(`{"code PIN": 482913}`, `{"Mot de passe": "tournesol"}`, `mot_de_passe = {"Mot de passe": "${V}"}`);
    // Des blancs entre la clé citée et « : » : « "password" : "…" ».
    cas.push(`{"password" : "${V}"}`, `{'db_password'  : '${V}'}`, `{"Mot de passe" : "${V}"}`, `{"code PIN"\t: 482913}`);
    trouves(cas);
    videes(cas);
    const proches = [
      `{"Mot de passe": ""}`, `{"Mot de passe": null}`, `{"Mot de passe": "********"}`, `{"Mot de passe": "[masqué]"}`, `{"code PIN": 12}`,
      `{"label": "Mot de passe", "value": ""}`, `{"code postal": "1003"}`, `{"Code promo": "NOEL2026"}`, `{"password" : ""}`,
      `type={inscription ? "new-password" : "current-password"}`, `const t = vide ? "Mot de passe" : "Saisissez-le";`,
      `{"/change-password": "mot_de_passe"}`,
    ];
    ordinaires(proches);
    rendues(proches);
  });

  it("6 bis. une clé citée lue à côté des lectures de clesLues : les paires lues par elles restent lues, la valeur reste lue", () => {
    const W = "Tournesol88";
    const cas = [
      // Lues par clesLues comme sur main : une fausse paire avant ne prend pas la clé.
      `{"type" : "password": "${W}"}`, `("wifi" : "pwd": "${W}")`,
      // Une clé qui porte des signes avant ou après son mot, après des blancs, à la ligne, dans une liste, entre guillemets typographiques.
      `{"Mot de passe*": "${W}"}`, `{"🔑 Mot de passe": "${W}"}`, `{"• Mot de passe": "${W}"}`, `{"Gmail (password)": "${W}"}`,
      `- "Mot de passe": "${W}"`, `{\n${" ".repeat(41)}"Mot de passe": "${W}"}`, `{“password”: “${W}”}`, `{« Mot de passe » : « ${W} »}`,
      `{'code d’accès' => '${W}'}`, `{"Mot de passe ?" = "${W}"}`,
      // La valeur reste lue par la recherche.
      `cfg = {"script" : "PGPASSWORD=Tournesol-8841 psql -h db"}`, `{"x" : "db_password=Tournesol-8841"} fin`,
    ];
    trouves(cas);
    videes(cas);
    const proches = [
      // Une condition, même coupée en ligne.
      `autoComplete={inscription ?\n  "new-password" : "current-password"}`, `$type = $visible ?\n    "password" : "text123";`,
      `const label = vide ?\n  "Mot de passe" : "Saisissez-le";`, `x ?"password" : "abc123"`,
      // Une comparaison, une route, un mot dans un mot.
      `if ("password" == "abc123") {}`, `{"/reset-password" : "page123"}`, `{"Motdepassewifi" : "abc123"}`,
    ];
    ordinaires(proches);
    rendues(proches);
  });

  it("les rendus enchaînés : un texte qui mêle plusieurs écritures, lu d'une traite, lignes comprises", () => {
    trouves([
      `<p>mot de pa&#8203;sse : ${V}</p>`, `{"db_pass\u200Bword": "${V}"}`, `<td>Mot de pa\u00ADsse</td><td>${V}</td>`,
      `password&ZeroWidthSpace;: ${E}`, `mot de pa\u200Bsse : tournesol\nensuite, la salle du fond`,
    ]);
    ordinaires([
      `<p>Mot de passe : obligatoire</p><p>Identifiant : votre e-mail</p>`, `<p>Le mot de pa&shy;sse est long</p><p>et compliqué</p>`,
      `<li>Mot de passe : 12 signes</li><li>une majuscule</li>`, `<div>Mot de passe</div><div>oublié ?</div>`,
    ]);
  });

  it("7. dans un texte de plusieurs lignes, une ligne qui finit par « : valeur » ou « = valeur » lue comme une ligne de fiche", () => {
    trouves([`Accès\nMot de passe : tournesol\nensuite, la salle du fond`, `Wi-Fi\nmot de passe = chatnoir\npuis la salle`, `Password: sunflower\nthen the back room`, `Accès Wi-Fi\nPasswort: sonnenblume\ndanach links`]);
    ordinaires([
      `Le mot de passe est long\net compliqué`, `The password is long\nand complicated`, `Mot de passe : obligatoire\nIdentifiant : votre e-mail`,
      `Password: required\nUsername: your e-mail`,
    ]);
  });

  it("8. une ligne qui porte un identifiant puis un mot de passe, lue seule", () => {
    trouves([`identifiant jdupont, mot de passe Soleil\nmerci de vérifier`, `username jsmith password Sunshine\nthanks`]);
    ordinaires([`Identifiant et mot de passe oubliés\nContactez le support`, `L'e-mail et le mot de passe sont obligatoires.\nMerci.`, `Enter your username and password\nto continue`]);
  });

  it("9. une valeur absente (None, null) n'est pas lue comme une valeur par les lectures ajoutées", () => {
    ordinaires([
      `def connecter(hote, password=None):\n    return ouvrir(hote)`, `cle = load_pem_private_key(texte.encode(), password=None)\nreturn cle`,
      `Identifiant : jdupont\nMot de passe : null\nà définir plus tard`, `config = {\n  password: null,\n  user: 'lea'\n}`, `DB_PASSWORD=none\nDB_USER=lea`,
      `| Mot de passe | null |`,
    ]);
  });
});

describe("la borne de la lecture des secrets : un signe répété n'est pas un secret", () => {
  const large = (x: string) => x.replace(/[!-~]/g, (c) => String.fromCharCode(c.charCodeAt(0) + 0xfee0));
  const chiffres = (x: string, zero: number) => x.replace(/\d/g, (d) => String.fromCharCode(zero + Number(d)));
  const sl = "ﷺ".repeat(50);
  const km = "㌖".repeat(200);
  const CARTE = "4111 1111 1111 1111";

  it("un signe répété qui gonfle à la lecture n'est pas un secret : le message et la réponse passent", () => {
    ordinaires(["ﷺ".repeat(5), `Merci ${sl}`, `// ${km}`, `Le compte rendu ${km} est en ligne.`, J([{ id: 1, nom: sl }])]);
    rendues([J([{ id: 1, nom: sl }, { id: 2, nom: "Revue de sprint" }]), J({ commentaire: `// ${km}` })]);
  });

  it("un vrai secret est trouvé, seul ou à côté des mêmes signes, dans la lecture signe à signe comme dans le texte", () => {
    const cle = "AKIA" + "Z7Q2XK4M9WPL3TNB";
    const secrets = [
      `mot de passe : ${V}`, `sk-${"a1B2c3D4e5F6g7H8i9J0"}`, `la clé : ${large(cle)}`, `carte ${chiffres(CARTE, 0x660)}`,
      `carte ${chiffres(CARTE, 0x966)}`, CARTE.replace(/ /g, "\u2800"), CARTE.replace(/ /g, "\t"), `mot de pa\u0301sse : ${V}`,
    ];
    for (const s of secrets) {
      trouves([s, `${sl} ${s}`, `${s}\n${km}`, J([{ nom: sl }, { note: s }])]);
      videes([J([{ id: 1, nom: sl }, { id: 2, note: s }])]);
    }
    // Un message en JSON est lu aussi pour ses chaînes décodées.
    trouves([J([{ note: J({ password: V }) }]), J([{ nom: sl }, { note: J({ password: V }) }])]);
  });

  it("un texte de plus de LECTURE_MAX signes, ou dont la lecture en compte autant, reste un secret", () => {
    expect(contientSecret("a".repeat(LECTURE_MAX + 1))).toBe(true);
    expect(contientSecret("ﷺ".repeat(Math.ceil(LECTURE_MAX / 18) + 10))).toBe(true);
    expect(trouveCle("ﷺ".repeat(Math.ceil(LECTURE_MAX / 18) + 10), BORNE_SECRETS)).toBe(true);
  });
});

describe("ce qu'une réponse JSON donne à lire (lectureReponse)", () => {
  it("les morceaux de texte riche, à « plain_text », « text », « content », « textRun.content » ou « text.content » : joints dans chaque liste, puis chacun seul", () => {
    const v = {
      a: [{ plain_text: "Mot de " }, { plain_text: "passe" }],
      b: [{ type: "text", text: "pass" }, { type: "text", text: "word" }],
      c: [{ type: "link", content: "pass" }, { type: "text", content: "code" }],
      d: [{ textRun: { content: "Pass" } }, { textRun: { content: "wort" } }],
      e: [{ text: { content: "md" } }, { text: { content: "p" } }],
      f: "seule",
    };
    expect(lectureReponse(v)).toEqual({
      textes: [
        "Mot de passe\npassword\npasscode\nPasswort\nmdp", "Mot de passe", "password", "passcode", "Passwort", "mdp", "text", "text", "link", "text", "seule",
        "Mot de ", "passe", "pass", "word", "pass", "code", "Pass", "wort", "md", "p",
      ],
      libelles: [],
    });
  });

  it("à « text » ou « content », un morceau a le genre « text » ou « link » ; une liste qui mêle des sortes de morceaux les joint aussi par sorte", () => {
    expect(lectureReponse({ results: [{ plain_text: "Mot de passe : " }, { type: "text", text: "voir plus bas" }, { plain_text: V }] }).textes).toContain(`Mot de passe : ${V}`);
  });

  it("les messages d'un fil : chacun sur sa ligne, à la suite ; le texte d'un message n'est jamais lu comme un libellé", () => {
    expect(lectureReponse({ messages: [{ type: "message", text: "Mot de passe :", ts: "1765443600.000100" }, { type: "message", text: V }] })).toEqual({
      textes: [`Mot de passe :\n${V}`, "Mot de passe :", V, "message", "Mot de passe :", "1765443600.000100", "message", V],
      libelles: [],
    });
  });

  it("les autres champs d'un objet à morceau sont lus comme le reste", () => {
    expect(lectureReponse([{ type: "text", text: { content: "Bonjour", link: { url: "https://exemple.ch" } }, plain_text: "Bonjour" }])).toEqual({
      textes: ["Bonjour", "text", "Bonjour", "https://exemple.ch", "Bonjour"],
      libelles: [],
    });
  });

  it("dans chaque objet, une chaîne qui finit par « : » ou « = » et la chaîne qui la suit", () => {
    expect(lectureReponse({ titre: "Mot de passe :", n: 3, description: V, sous: { label: "Code =", valeur: "4821", fin: "x" } }).libelles).toEqual([
      ["Mot de passe :", V],
      ["Code =", "4821"],
    ]);
  });

  it("à la profondeur du relais, la lecture échoue « incertain » ; juste avant, elle lit tout", () => {
    expect(lectureReponse(imbrique(PROFONDEUR_REPONSE - 1)).textes).toEqual(["x"]);
    expect(() => lectureReponse(imbrique(PROFONDEUR_REPONSE))).toThrow("incertain : réponse trop profonde");
    expect(() => reponseBornee(J(imbrique(PROFONDEUR_REPONSE + 10)), false)).toThrow("incertain : réponse trop profonde");
  });
});

describe("la borne du relais sur une réponse en JSON (reponseBornee)", () => {
  it("valeurJson : un objet, une liste ou une chaîne en JSON ; rien d'autre", () => {
    expect(valeurJson(' {"a": 1}')).toEqual({ a: 1 });
    expect(valeurJson("[1]")).toEqual([1]);
    expect(valeurJson('"x"')).toBe("x");
    for (const t of ["Fait.", "42", "true", "{a: 1}", "[", ""]) expect(valeurJson(t), t).toBeUndefined();
  });

  it("10. les morceaux de texte riche joints : une page, un fil, un document, un ticket", () => {
    videes([
      J({ results: [paragraphe("Mot de passe : ", V)] }), J({ results: [paragraphe("Password: ", E)] }),
      J({ blocks: blocsSlack("mot de passe : ", V) }), J({ blocks: blocsSlack("Wi-Fi password: ", E) }),
      J(documentTexte("Mot de passe : ", `${V}\n`)), J(documentTexte("Passcode: ", "482913\n")),
      J(ticket("Mot de passe : ", V)), J(ticket("Password: ", E)),
      J({ ok: true, messages: [slack("Mot de passe :"), slack(V)] }),
    ]);
    rendues([
      J({ ok: true, messages: [slack("On se voit à 14 h ", "pour la revue ?"), slack("Oui, salle 2.")] }),
      J({ results: [paragraphe("Code PIN des badges : ", "à renouveler en janvier")] }),
      J({ results: [paragraphe("Mot de passe : ", "12 signes au moins")] }),
      J({ ok: true, messages: [{ type: "message", user: "U02ABCDEF", text: "Quelqu'un a le mot de passe du wifi :", ts: "1765443600.000100" }, slack("Oui, je te l'envoie en privé.")] }),
      J({
        kind: "calendar#event", id: "7k2m4n6p8q0r2s4t6u8v0w2x4y", summary: "Revue de sprint", location: "Salle 2",
        start: { dateTime: "2026-12-15T09:00:00+01:00" }, end: { dateTime: "2026-12-15T09:45:00+01:00" },
        attendees: [{ email: "lea@exemple.ch", responseStatus: "accepted" }],
        conferenceData: { entryPoints: [{ entryPointType: "video", uri: "https://visio.exemple.ch/r/revue-sprint", label: "visio.exemple.ch/r/revue-sprint" }] },
      }),
    ]);
  });

  it("11. chaque texte lu comme une ligne d'un texte plus long, tel quel puis en formes simples", () => {
    videes([
      J({ note: `Mot de passe\n${V}` }), J({ note: "Code PIN\n4821\n" }), J({ note: "identifiant jdupont, mot de passe Soleil" }),
      J({ body: "Password: sunflower\nthen the back room" }), J({ note: "username jsmith, password Sunshine" }), J({ note: `Passwort\uFF1A\n${V}` }),
    ]);
    rendues([
      J({ title: "Changer de mot de passe", id: "8f3a2c91-4b2d-4e6f-9a1b-2c3d4e5f6a7b" }),
      J({ body: "Le mot de passe est long\net compliqué" }), J({ note: "The password is long\nand complicated" }),
    ]);
  });

  it("12. un libellé fort qui finit par « : » ou « = », joint à la chaîne qui le suit dans le même objet", () => {
    videes([
      J({ title: "Mot de passe :", description: V }), J({ champ: "Code PIN :", valeur: "4821" }), J({ title: "Mot de passe du Wi-Fi :", n: 3, description: "chatnoir" }),
      J({ label: "Password =", value: "sunflower" }),
    ]);
    rendues([
      J({ titre: "Code PIN des badges :", texte: "à renouveler en janvier" }), J({ label: "Mot de passe :", aide: "12 signes au moins" }),
      J({ label: "Code postal :", valeur: "1204" }), J({ question: "Quel est votre mot de passe ?", reponse: "Je ne sais plus" }),
      J({ label: "Password:", hint: "At least 12 characters" }),
    ]);
  });

  it("les valeurs déjà lues par la voie remplacent la lecture du texte ; contientSecretLu les lit de même", () => {
    expect(reponseBornee("Fait.", false, [{ title: "Mot de passe :", description: V }])).toEqual({ texte: "", erreur: false, secret: true });
    expect(reponseBornee("Fait.", true, [undefined, { title: "Revue de sprint" }])).toEqual({ texte: "Fait.", erreur: true });
    expect(contientSecretLu({ results: [paragraphe("Mot de passe : ", V)] })).toBe(true);
    expect(contientSecretLu({ results: [paragraphe("La boutique ouvre ", "le 3 mars.")] })).toBe(false);
  });
});

describe("un libellé de secret et sa valeur, rangés à part (lectureReponse avec ses paires)", () => {
  /** Une propriété de page à texte riche. */
  const propriete = (nom: string, ...morceaux: string[]) => ({ properties: { [nom]: { id: "a%3Db", type: "rich_text", rich_text: morceaux.map(riche) } } });
  /** Les formes lues, pour une valeur. */
  const formes = (v: string) => [
    J(propriete("Mot de passe", v)), J(propriete("🔑 Mot de passe", v.slice(0, 4), v.slice(4))),
    J({ properties: { "Gmail (password)": { id: "t1", type: "title", title: [riche(v)] } } }),
    J({ values: [["Mot de passe", v]] }), J({ range: "A1:C2", values: [["Nom", "Mot de passe", "Rôle"], ["Léa", v, "admin"]] }),
    J({ label: "Mot de passe", value: v }), J({ name: "password", value: v }), J({ field: "Code PIN", values: [v] }),
    J({ password: [v] }), J({ fields: [{ key: "db_password", value: { plain_text: v } }] }),
    `"Mot de passe","${v}"`, `"Nom";"Mot de passe"\n"Léa";"${v}"`, `"Login"\t"Password"\r\n"lea"\t"${v}"`,
  ];

  it("chaque forme : un mot de passe avec des chiffres, et un mot seul", () => {
    for (const v of [V, "tournesol"]) {
      trouves(formes(v));
      videes(formes(v));
    }
  });

  it("un code en nombre, dans un tableau et dans un champ", () => {
    videes([J({ values: [["Nom", "Code PIN"], ["Léa", 482913]] }), J({ label: "Code PIN", value: 482913 })]);
  });

  it("restent ordinaires : une valeur vide ou masquée, un en-tête seul, un nom qui ne finit pas par un mot de secret", () => {
    const cas = [
      J({ values: [["Nom", "Mot de passe", "Rôle"], ["Léa", "", "admin"], ["Marc", null, "lecture"]] }),
      J({ values: [["Nom", "Mot de passe", "Rôle"], ["Léa", "********", "admin"], ["Marc", "•••", "lecture"]] }),
      J(propriete("Mot de passe", "********")), J(propriete("Mot de passe", "")), J(propriete("Mot de passe", "•••")),
      J({ properties: { "Mot de passe": { type: "rich_text", rich_text: [] } } }),
      J([["Nom", "Mot de passe", "Rôle"]]), J({ values: [["Nom", "Mot de passe", "Rôle"]] }),
      J({ name: "password", type: "password", value: "" }), J({ label: "Mot de passe", value: "********" }),
      J({ name: "Password policy", value: "strong" }), J({ password_hash: ["abc"] }),
      `"Nom","Mot de passe","Rôle"`, `"Nom","Rôle"\n"Léa","admin"`,
    ];
    ordinaires(cas);
    rendues(cas);
  });

  it("un nom de champ et sa valeur, sans casse ; le texte d'un objet à titre", () => {
    for (const v of [V, "tournesol"]) {
      const cas = [J({ Key: "Password", Value: v }), J({ Name: "db_password", Value: v }), J({ title: "Password", text: v }), J({ LABEL: "Mot de passe", Content: v })];
      trouves(cas);
      videes(cas);
    }
  });

  it("la valeur d'une propriété à sa clé de genre : un nombre, un téléphone, un e-mail, un choix, des choix, une formule", () => {
    const prop = (genre: string, valeur: unknown) => J({ properties: { "Mot de passe": { id: "a%3Db", type: genre, [genre]: valeur } } });
    for (const v of [V, "tournesol"]) {
      const cas = [
        prop("phone_number", v), prop("email", v), prop("select", { id: "s1", name: v, color: "red" }),
        prop("multi_select", [{ id: "s1", name: v, color: "red" }]), prop("formula", { type: "string", string: v }),
      ];
      trouves(cas);
      videes(cas);
    }
    videes([J({ properties: { "Code PIN": { type: "number", number: 482913 } } })]);
  });

  it("une valeur un cran plus bas : un objet dans une liste, un objet sous une clé de corps, une cellule objet", () => {
    for (const v of [V, "tournesol"]) {
      const cas = [
        J({ password: [{ value: v }] }), J({ name: "password", values: [{ value: v }] }), J({ password: { value: { text: v } } }),
        J({ password: [{ value: { text: v } }] }), J([["Service", "Password"], ["gmail", { value: v }]]),
      ];
      trouves(cas);
      videes(cas);
    }
  });

  it("un tableau après un titre ou un élément qui n'est pas une ligne : l'en-tête de chaque colonne est son dernier libellé", () => {
    for (const v of [V, "tournesol"]) {
      const cas = [
        J([["Rapport"], ["Service", "Password"], ["gmail", v]]), J(["Export", ["Service", "Password"], ["gmail", v]]),
        J({ values: [["Service", "Password"], ["gmail", "********"], ["Rapport"], ["drive", v]] }),
      ];
      trouves(cas);
      videes(cas);
    }
  });

  it("un texte en cellules, ligne par ligne : un BOM, des blancs, des cellules sans guillemets, une virgule finale, glissé en chaîne", () => {
    for (const v of [V, "tournesol"]) {
      const cas = [
        `\uFEFF"Service","Password"\n"gmail","${v}"`, `Export du coffre\n"Service" , "Password"\n"gmail",\t"${v}"`,
        `"Service",Password\ngmail,"${v}"`, `"Service","Password",\n"gmail","${v}",`, `"Service","Password"\nune ligne "à part"\n"gmail","${v}"`,
        J({ csv: `"Service","Password"\n"gmail","${v}"` }), J({ fichier: { nom: "export.csv", texte: `"Login";"Mot de passe"\r\n"lea";"${v}"` } }),
        `"Service","Password","Note"\n"gmail","${v}","a\nb"`, `"Service","Note","Password"\n"gmail","a\r\nb","${v}"`,
        `Export "coffre"\r"Service","Password"\r"gmail","${v}"`, `"Login" \t "Password"\n"lea"\t "${v}"`,
      ];
      trouves(cas);
      videes(cas);
    }
  });

  it("une fiche en lignes de deux cellules, sa première ligne comprise", () => {
    const cas = [J({ values: [["Mot de passe", V], ["", ""]] }), J([["Mot de passe", "tournesol"], ["Identifiant", ""]])];
    trouves(cas);
    videes(cas);
  });

  it("restent ordinaires : une colonne d'adresses de pages sous un libellé court, des citations, un titre et sa phrase", () => {
    const cas = [
      J([["Tableau", "Pin"], ["Recettes", "https://www.pinterest.com/pin/123456/"]]),
      J({ values: [["Tableau", "Pin", "Note"], ["Recettes", "https://www.pinterest.com/pin/123456/", "4"], ["Jardin", "https://www.pinterest.com/pin/654321/", "5"]] }),
      `"Tableau","Pin"\n"Recettes","https://www.pinterest.com/pin/123456/"`,
      J({ text: `"Bonjour", dit Léa, "tu viens ?"` }), `"Bonjour", dit Léa.\n"À demain", répond Marc.`,
      J({ title: "Mot de passe", text: "Votre mot de passe a été changé." }),
      J([["Identifiants", "Password"], ["Service", "Password"], ["gmail", "********"]]),
      J({ values: [["Board", "Pin"], ["Recettes", "pinterest.com/pin/123456"]] }),
    ];
    ordinaires(cas);
    rendues(cas);
  });

  it("restent ordinaires : des tâches, des questions et des tickets qui parlent d'un mot de passe, une liste en JSON", () => {
    const cas = [
      J({ values: [["Tâche", "Statut"], ["Reset password", "Done"], ["Acheter du lait", "Todo"]] }), J({ values: [["Tâche", "Statut"], ["Changer le mot de passe", "Fait"]] }),
      J([["Question", "Réponse"], ["Comment changer mon mot de passe ?", "Réglages"]]), J([{ title: "Forgot password", text: "Résolu" }]),
      JSON.stringify(["Forgot password", "Settings", "Logout"], null, 2), J({ label: "Gmail (password)", value: "tournesol" }),
    ];
    ordinaires(cas);
    rendues(cas);
  });

  it("sous un libellé en phrase, hors d'une clé, une valeur avec un chiffre ; sous le mot seul, toute valeur ; une adresse avec ses identifiants", () => {
    const cas = [
      J([["Tâche", "Statut"], ["Reset password", V]]), J({ label: "Gmail (password)", value: V }), J([{ title: "Forgot password", text: "4821-tournesol" }]),
      J({ label: "🔑 Mot de passe :", value: "tournesol" }), J({ label: "Password*", value: "tournesol" }), J({ label: "Code PIN", value: "tournesol" }),
      J({ values: [["Board", "Pin"], ["Recettes", "user:pass@pinterest.com/pin/123456"]] }),
      J({ values: [["Board", "Pin"], ["Recettes", "https://lea:4821@pinterest.com/pin/123456"]] }),
    ];
    trouves(cas);
    videes(cas);
  });

  it("sans fonction, la lecture ne change pas ; avec elle, ses paires et leur libellé lu", () => {
    const v = { values: [["Nom", "Mot de passe"], ["Léa", V]], label: "Code PIN", value: "4821", type: "rich_text" };
    expect(lectureReponse(v)).not.toHaveProperty("paires");
    expect(lectureReponse(v, (n) => /^(?:mot de passe|code pin)$/i.exec(n)?.[0].toLowerCase()).paires).toEqual([
      ["code pin", "Code PIN", "4821", false],
      ["mot de passe", "Mot de passe", V, false],
    ]);
  });
});

describe("une réponse glissée en chaîne dans une autre", () => {
  /** `feuille` en JSON, glissée `n` fois en chaîne dans un objet. */
  const glissee = (feuille: unknown, n: number) => {
    let v = J(feuille);
    for (let i = 0; i < n; i++) v = J({ a: v });
    return v;
  };

  it("lue à chaque niveau : par le message (contientSecret) et par la borne (reponseBornee), à deux et trois niveaux", () => {
    const cas = [
      `{"a": "{\\"b\\": \\"{\\\\\\"password\\\\\\": \\\\\\"${V}\\\\\\"}\\"}"}`,
      glissee({ password: V }, 2), glissee({ password: V }, 3), glissee({ "Mot de passe": V }, 3),
      glissee([{ plain_text: "Mot de passe : " }, { plain_text: V }], 2),
      J({ texte: glissee({ notes: [{ type: "text", text: `code PIN 482913` }] }, 2) }),
    ];
    trouves(cas);
    videes(cas);
    expect(contientSecretLu({ a: glissee({ password: V }, 2) })).toBe(true);
  });

  it("glissée sur plusieurs niveaux, à côté d'une clé de secret à longue phrase", () => {
    let c = 0;
    const feuille = () => `bonjour tout le monde numéro ${c++} ` + "lorem ipsum dolor ".repeat(100);
    const niveau = (k: number): unknown =>
      k === 0 ? { x: [{ plain_text: feuille() }], y: [{ plain_text: feuille() }] } : { x: [{ plain_text: J(niveau(k - 1)) }], y: [{ plain_text: J(niveau(k - 1)) }] };
    const cas = [J({ s: J(niveau(3)), password: "obligatoire pour tous les comptes. ".repeat(300).slice(0, 8000) })];
    trouves(cas);
    videes(cas);
  });

  it("des textes ordinaires glissés restent ordinaires", () => {
    const cas = [
      `{"a": "{\\"b\\": \\"{\\\\\\"titre\\\\\\": \\\\\\"Réunion\\\\\\"}\\"}"}`,
      J({ a: J("Le mot de passe est-il obligatoire ?") }), glissee({ question: "Le mot de passe est-il obligatoire ?" }, 3),
      glissee({ "Mot de passe": "" }, 2), glissee({ label: "Mot de passe", value: "" }, 3), glissee({ titre: "Réunion", lieu: "salle 3" }, 4),
      J({ results: [paragraphe(J({ titre: "Réunion", lieu: "salle 3" }), " à 14 h")] }),
    ];
    ordinaires(cas);
    rendues(cas);
  });

  it("glissée derrière un texte : un préfixe, un BOM, une espace insécable, une clôture, un texte après", () => {
    const W = "Tournesol88";
    const g2 = glissee({ password: W }, 2);
    const cas = [
      J({ x: "Résultat : " + g2 }), J({ x: "\uFEFF" + g2 }), J({ x: "\u00A0" + g2 }), J({ x: "```json\n" + g2 + "\n```" }),
      J({ x: g2 + " (fin)" }), "Voici la réponse : " + g2, "\uFEFF" + g2, g2 + "\nfin", J([{ a: 1 }, "Réponse : " + J([{ password: W }])]),
    ];
    trouves(cas);
    videes(cas);
    expect(contientSecretLu({ x: "Résultat : " + g2 })).toBe(true);
    const ordinaires_ = [
      "Voici la réponse : " + glissee({ titre: "Réunion", lieu: "salle 3" }, 2), J({ x: "Ordre du jour [point 3] {salle 2}" }),
      J({ x: "Résultat : " + glissee({ "Mot de passe": "" }, 2) }),
    ];
    ordinaires(ordinaires_);
    rendues(ordinaires_);
  });

  it("une valeur glissée plus profonde que PROFONDEUR_REPONSE compte comme un secret ; un message aussi ; la réponse reçue au relais lève toujours", () => {
    const profonde = "[".repeat(PROFONDEUR_REPONSE + 8) + "]".repeat(PROFONDEUR_REPONSE + 8);
    const cas = [J({ a: profonde }), "Réponse : " + profonde];
    trouves(cas);
    videes(cas);
    expect(contientSecretLu({ a: profonde })).toBe(true);
    expect(contientSecret(profonde)).toBe(true);
    expect(() => reponseBornee(profonde, false)).toThrow("incertain : réponse trop profonde");
  });

  it("au-delà de PROFONDEUR_CHAINES chaînes, une chaîne qui se lit encore en JSON compte comme un secret", () => {
    const quatre = glissee({ titre: "Réunion" }, 4);
    const cinq = glissee({ titre: "Réunion" }, 5);
    ordinaires([quatre]);
    rendues([quatre]);
    trouves([cinq]);
    videes([cinq]);
    // Une chaîne qui ne se lit pas en JSON, au même niveau, reste ordinaire.
    const texte = glissee({ a: J({ a: J({ a: J({ a: "[ordre du jour]" }) }) }) }, 1);
    ordinaires([texte]);
  });
});

describe("les trois voies du relais", () => {
  const VERSION = "20261208_00";
  // Notion relevé de nouveau le 11.12.2026 (W15).
  const VERSION_NOTION = "20261211_00";
  const UUID_PAGE = "9f8e7d6c-5b4a-4321-8fed-cba987654321";
  const WOO = { baseUrl: "https://boutique.exemple-client.ch", consumerKey: `ck_${"a1".repeat(20)}`, consumerSecret: `cs_${"b2".repeat(20)}` };
  const vide = { texte: "", erreur: false, secret: true };
  const reglerApplis = (d: Json) => env.FAUX.fetch("https://x/__applications", { method: "POST", body: J(d) });
  const relais = (titulaire: string, f: (r: Json) => Promise<unknown>) =>
    dans(titulaire, async (m) => f((m as unknown as VraiMagasin).env.RELAIS as unknown as Json).then((r) => r as Json, (e: Error) => ({ erreur: e.message }) as Json));
  /** Un appel d'outil par le fournisseur de connexions, au relais. */
  const fournisseur = (titulaire: string, d: Json) => relais(titulaire, async (r) => r.appelerComposio(await commeLInstance(d)));
  /** Brancher une application du faux fournisseur ; rend le compte et l'utilisateur opaque du branchement. */
  async function brancher(jeton: string, slug: string): Promise<{ compte: string; utilisateur: string }> {
    const r = await appel("/applications", jeton, { slug });
    expect(r.statut, slug).toBe(200);
    const compte = new URL(r.corps.url).pathname.split("ln_")[1];
    const lien = JSON.parse((await journal()).filter((x) => x.chemin.endsWith("/connected_accounts/link")).at(-1)!.corps);
    const etatLien = new URLSearchParams(lien.callback_url.split("?")[1]).get("application")!;
    expect((await appel("/applications/retour", jeton, { etat: etatLien, compte, statut: "success" })).statut, slug).toBe(201);
    await viderJournaux();
    return { compte, utilisateur: lien.user_id };
  }

  beforeEach(async () => {
    await viderJournaux();
    await regler({ defaut: true });
    await reglerApplis({ defaut: true });
    await env.FAUX.fetch("https://x/__outils", { method: "POST", body: J({ version: 1 }) });
  });
  afterEach(async () => {
    await regler({ defaut: true });
    await reglerApplis({ defaut: true });
  });

  it("le fournisseur, sans coupe : la donnée lue telle quelle ; en erreur, l'objet de l'erreur", async () => {
    const t = await inscrire("lectures-fournisseur@exemple.fr");
    const { compte, utilisateur } = await brancher(t.jeton, "github");
    const d = { outil: "GITHUB_GET_A_PULL_REQUEST", utilisateur, compte, arguments: { owner: "megga", repo: "site.web", pull_number: 42 }, version: VERSION };
    await regler({ w3: { prReponse: { number: 42, title: "Accès au serveur", body: `Mot de passe\n${V}` } } });
    expect(await fournisseur(t.titulaire, d)).toEqual(vide);
    const ordinaire = { number: 42, title: "Changer de mot de passe", body: "Le mot de passe est long\net compliqué" };
    await regler({ w3: { prReponse: ordinaire } });
    expect(await fournisseur(t.titulaire, d)).toEqual({ texte: J(ordinaire), erreur: false });
    await regler({ w3: { prReponse: null, echec: { message: "Mot de passe :", detail: V } } });
    expect(await fournisseur(t.titulaire, d)).toEqual({ ...vide, erreur: true });
    await regler({ w3: { prReponse: null, echec: { message: "Not Found", status: 404 } } });
    expect(await fournisseur(t.titulaire, d)).toEqual({ texte: J({ message: "Not Found", status: 404 }), erreur: true });
  });

  it("le fournisseur, avec la coupe d'une page : un morceau « Mot de passe : tournesol » suivi d'un autre vide la réponse coupée", async () => {
    const t = await inscrire("lectures-coupe@exemple.fr");
    const { compte, utilisateur } = await brancher(t.jeton, "notion");
    const d = { outil: "NOTION_FETCH_BLOCK_CONTENTS", utilisateur, compte, arguments: { block_id: UUID_PAGE, page_size: 100 }, version: VERSION_NOTION, coupeReponse: "notion_blocs" };
    await regler({ w3: { pageBlocs: [paragraphe("Mot de passe : tournesol", " et le badge à l'accueil")] } });
    expect(await fournisseur(t.titulaire, d)).toEqual({ ...vide, coupeReponse: "notion_blocs" });
    await regler({ w3: { pageBlocs: [paragraphe("Code PIN des badges : ", "à renouveler en janvier")] } });
    const r = await fournisseur(t.titulaire, d);
    expect(r).toMatchObject({ erreur: false, coupeReponse: "notion_blocs" });
    expect(r.secret).toBeUndefined();
    expect(r.texte).toContain("à renouveler en janvier");
  });

  it("un serveur MCP : chaque texte en JSON lu à part", async () => {
    const t = await inscrire("lectures-mcp@exemple.fr");
    const lire = (texte: string) =>
      relais(t.titulaire, (r) => r.appelerOutilTiers({ url: "https://outils.example/mcp", outil: "lire_notes", arguments: { requete: `envers:${[...texte].reverse().join("")}` } }));
    expect(await lire(J({ results: [{ plain_text: "Mot de passe : " }, { plain_text: V }] }))).toEqual(vide);
    expect(await lire(J({ title: "Password:", value: E }))).toEqual(vide);
    const fil = J({ ok: true, messages: [slack("On se voit à 14 h ", "pour la revue ?")] });
    expect(await lire(fil)).toEqual({ texte: fil, erreur: false });
  });

  it("une application à clé : la réponse de la boutique lue en JSON", async () => {
    const t = await inscrire("lectures-boutique@exemple.fr");
    const commandes = () => relais(t.titulaire, (r) => r.appelerApplication({ application: "woocommerce", action: "list_orders", cle: WOO, arguments: { search: "client@exemple.ch", per_page: 3 } }));
    await reglerApplis({ noteClient: `Mot de passe\n${V}` });
    expect(await commandes()).toEqual(vide);
    await reglerApplis({ noteClient: "Merci, livraison après 18 h." });
    const r = await commandes();
    expect(r.secret).toBeUndefined();
    expect(r.erreur).toBe(false);
    expect(JSON.parse(r.texte)[1].customer_note).toBe("Merci, livraison après 18 h.");
  });

  it("une application à clé : une réponse de plus de 40 000 signes est lue en JSON entière, avant la borne", async () => {
    const t = await inscrire("lectures-boutique-longue@exemple.fr");
    const commandes = () => relais(t.titulaire, (r) => r.appelerApplication({ application: "woocommerce", action: "list_orders", cle: WOO, arguments: { search: "client@exemple.ch", per_page: 3 } }));
    // Le secret tôt dans la réponse, dans ce qu'elle donne à lire ; la suite la porte à près de 45 000 signes.
    const suite = " Merci, livraison après 18 h.".repeat(1_500);
    await reglerApplis({ noteClient: `Mot de passe\n${V}\n${suite}` });
    expect(await commandes()).toEqual(vide);
    await reglerApplis({ noteClient: `Rappel${suite}` });
    const r = await commandes();
    expect(r.secret).toBeUndefined();
    expect(r).toMatchObject({ erreur: false, tronque: true });
    expect(r.texte.length).toBeLessThanOrEqual(20_000);
  });
});
