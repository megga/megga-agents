// Les clés d'API, jetons et clés privées font passer un texte en classe A (passerelle/src/classes.ts, raison « cle ») : la
// tâche reste sur les modèles maison. Seules des formes précises comptent ; un identifiant de fichier, une empreinte ou une
// phrase qui parle de clés restent hors de la classe A. L'instance retire aussi ces clés d'un message (secrets.ts).
//
// Toutes les valeurs sont fausses et construites par morceaux : aucune n'a la forme d'une vraie clé dans le dépôt.

import { env } from "cloudflare:test";
import { beforeEach, describe, expect, it } from "vitest";
import type { Message, RequeteModele } from "../commun/modele";
import { classer, contientA } from "../passerelle/src/classes";
import { contientSecret } from "../src/titulaire/secrets";
import { OUTILS_CLONE } from "../src/titulaire/outils";
import { journal, viderJournaux } from "./c3-outils";

const r = (motif: string, n: number) => motif.repeat(Math.ceil(n / motif.length)).slice(0, n);
const PEM_DEBUT = "-----BEGIN " + "PRIVATE KEY-----";
const PEM_CORPS = r("MIIEvQIBADANBgkqhkiG9w0BAQEFAASCBKcwggSjAgEAAoIBAQC7", 64);
const SK_LIVE = "sk_" + "live_" + r("51Hx7Ab2Cd4Ef6Gh8Ij0Kl", 32);
const JWT = "eyJ" + "hbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9" + ".ey" + "JzdWIiOiIxMjM0NTY3ODkwIiwibmFtZSI6IkNhbWlsbGUifQ" + "." + r("SflKxwRJSMeKKF2QT4fwpMeJf36POk6yJV_adQssw5c", 43);
/** En pleine chasse : chaque signe ASCII visible remplacé par sa forme large. */
const large = (s: string) => s.replace(/[!-~]/g, (c) => String.fromCharCode(c.charCodeAt(0) + 0xfee0));

/** Chaque forme retenue, avec son nom. */
const CLES: [string, string][] = [
  ["sk- (projet)", "sk-" + "proj-" + r("Ab3dEf6hIj9kLm2n", 48)],
  ["sk- (à second préfixe)", "sk-" + "svc-ab07-" + r("Qw7eRt5yUi3oPa1s_D-f", 60)],
  ["sk_live_", "sk_" + "live_" + r("51Hx7Ab2Cd4Ef6Gh8Ij0Kl", 32)],
  ["rk_live_", "rk_" + "live_" + r("51Hx7Ab2Cd4Ef6Gh8Ij0Kl", 32)],
  ["sk_test_", "sk_" + "test_" + r("4eC39HqLyjWDarjtT1zdp7dc", 24)],
  ["whsec_", "whsec_" + r("Zx8Yw6Vu4Ts2Rq0Po", 32)],
  ["AKIA", "AKIA" + r("Z7Q2XK4M9WPL3TNB", 16)],
  ["ASIA", "ASIA" + r("Q4M8ZT2LKX7PW9NB", 16)],
  ["ghp_", "gh" + "p_" + r("a1B2c3D4e5F6g7H8i9J0", 36)],
  ["gho_", "gh" + "o_" + r("Z9y8X7w6V5u4T3s2R1q0", 36)],
  ["ghs_", "gh" + "s_" + r("m3N4b5V6c7X8z9L0k1J2", 36)],
  ["github_pat_", "github" + "_pat_" + r("11ABCDE2F0", 22) + "_" + r("q8W7e6R5t4Y3u2I1o0P9", 59)],
  ["glpat-", "glp" + "at-" + r("x9Y8z7W6v5U4t3S2", 20)],
  ["xoxb-", "xo" + "xb-" + "2741563098-4815162342108-" + r("aB3cD4eF5gH6iJ7kL8mN9o", 24)],
  ["lien d'entrée de messagerie", "https://hooks.slack.com/services/" + "T0" + "ABCDEF12/" + "B0" + "GHIJKL34/" + r("p9O8i7U6y5T4r3E2w1Q0", 24)],
  ["AIza", "AI" + "za" + r("Sy9_Kx8-Lw7Mv6Nu5Ot4Ps3Qr2", 35)],
  ["hf_", "hf_" + r("PqRsTuVwXyZaBcDeFgHiJkLmNo", 34)],
  ["npm_", "np" + "m_" + r("Za9Yb8Xc7Wd6Ve5Uf4Tg3Sh2Ri1Qj0", 36)],
  ["SG.", "SG." + r("aB1cD2eF3gH4iJ5kL6mN7", 22) + "." + r("oP8qR9sT0uV1wX2yZ3aB4cD5eF6", 43)],
  ["shpat_", "shp" + "at_" + r("0123456789abcdef", 32)],
  ["EAA", "EAA" + r("BwzLixnjYBAO1ZCZBnZAh9", 140)],
  ["EAA (60 signes)", "EAA" + r("BwzLixnjYBAO1ZCZBnZAh9", 60)],
  ["gsk_", "gs" + "k_" + r("Gq4Wd8Fh2Jk6Lz0Xc3Vb7Nm1", 52)],
  ["GOCSPX-", "GOC" + "SPX-" + r("Hy7_Tg5-Rf3Ed1Ws9Qa2Zx4C", 28)],
  ["ya29.", "ya" + "29." + r("a0AfH6SMBx7Yk2Lp9Qr4St8Uv1Wx3Yz5_Ab-Cd6Ef", 160)],
  ["xapp-", "xa" + "pp-" + "1-A0" + "4BCDE5FGH-" + "6172839405162-" + r("9f8e7d6c5b4a3f2e1d0c", 64)],
  ["jeton de robot de messagerie", "81234" + "56789:AA" + r("Fq7Wd2Lk9Mz4Xc1Vb8Nh3Jg6", 33)],
  ["jeton de robot de messagerie dans l'adresse de son API", "https://api.exemple.org/bot" + "81234" + "56789:AA" + r("Fq7Wd2Lk9Mz4Xc1Vb8Nh3Jg6", 33) + "/sendMessage"],
  ["JWT", JWT],
  ["bloc PEM", `${PEM_DEBUT}\n${PEM_CORPS}\n${PEM_CORPS}\n-----END PRIVATE KEY-----`],
  ["bloc PEM (OpenSSH)", "-----BEGIN OPENSSH " + `PRIVATE KEY-----\n${PEM_CORPS}\n-----END OPENSSH PRIVATE KEY-----`],
  ["bloc PEM en base64", btoa(`${PEM_DEBUT}\n${PEM_CORPS}\n-----END PRIVATE KEY-----\n`)],
  ["bloc PEM RSA en base64", btoa("-----BEGIN RSA " + `PRIVATE KEY-----\n${PEM_CORPS}\n-----END RSA PRIVATE KEY-----\n`)],
  [
    "certificat suivi d'une clé, en base64",
    btoa("-----BEGIN " + `CERTIFICATE-----\n${PEM_CORPS}\n-----END CERTIFICATE-----\n${PEM_DEBUT}\n${PEM_CORPS}\n-----END PRIVATE KEY-----\n`),
  ],
  ["clé après « Bag Attributes », en base64", btoa(`Bag Attributes\n    localKeyID: 01 02 03 04\n${PEM_DEBUT}\n${PEM_CORPS}\n-----END PRIVATE KEY-----\n`)],
  ["chaîne de connexion", "postgres://camille:" + "Tr0ub4dor-88" + "@db.exemple.fr:5432/compta"],
  ["chaîne de connexion, « @ » dans le mot de passe", "postgres://admin:" + "p@ssW0rd2026" + "@db.exemple.fr:5432/compta"],
  ["chaîne de connexion sans nom", "redis://:" + "Tr0ub4dor88" + "@cache.exemple.fr:6379"],
  ["chaîne de connexion, « / » et « + » dans le mot de passe", "mongodb+srv://app:" + "Ab3/xY9+q" + "@cluster0.exemple.mongodb.net/compta"],
  ["adresse avec mot de passe", "https://admin:" + "Soleil-2026!" + "@nas.exemple.fr/partage"],
  ["adresse avec mot de passe, « / » dedans", "https://admin:" + "So/leil2026" + "@nas.exemple.fr/partage"],
  ["adresse avec mot de passe, chiffres puis « # »", "https://admin:" + "1234#Soleil" + "@nas.exemple.fr"],
  ["en-tête Basic sans remplissage", "Authorization: Basic " + btoa("camille:").replace(/=+$/, "")],
  ["Authorization: Bearer", "Authorization: Bearer " + r("Xk2Lm9Pq4Rs7Tu1Vw", 40)],
  ["Bearer seul", "le jeton : Bearer " + r("q1W2e3R4t5Y6u7I8o9P0", 32)],
  ["en-tête Bearer en minuscules", '{"authorization":"bearer ' + r("q1W2e3R4t5Y6u7I8o9P0", 32) + '"}'],
  ["Bearer seul en minuscules", "curl --oauth2-" + "bearer " + r("q1W2e3R4t5Y6u7I8o9P0", 32)],
  ["Bearer seul en majuscules", "BEARER " + r("q1W2e3R4t5Y6u7I8o9P0", 32)],
  ["Authorization: Basic", "Authorization: Basic " + btoa("camille:Tr0ub4dor-88")],
  ["Authorization: Basic, nom vide", "Authorization: Basic " + btoa(":" + r("q1W2e3R4t5Y6u7I8o9P0", 40))],
  ["Authorization: Basic, mot de passe de 1 500 signes", "Authorization: Basic " + btoa("registre:" + r("q1W2e3R4t5Y6u7I8o9P0", 1500))],
  ["Authorization: Basic, octets latin-1", "Authorization: Basic " + btoa("\u00ff:" + "b".repeat(380))],
  ["valeur nommée api_key", '"api_' + 'key": "' + r("a1B2c3D4e5F6g7H8", 32) + '"'],
  ["valeur nommée apiKey", "apiK" + "ey=" + r("Zq9Xw8Ce7Vr6Bt5Ny4", 24)],
  ["valeur nommée client_secret", "client_" + "secret: " + r("K7mP2xQ9rT4vW8yZ3b", 32)],
  ["valeur nommée secret_access_key", "AWS_SECRET_" + "ACCESS_KEY=" + r("wJalrXUtnFEMI/K7MDENG/bPxRfiCY1x", 40)],
  ["valeur nommée access_token", "access_" + "token=" + r("4f8b2c9d1e7a3f6b0c5d", 40)],
  ["valeur nommée refresh_token", '{"refresh' + '_token":"' + r("1//09aB3cD5eF7gH9iJ", 48) + '"}'],
  ["valeur nommée auth_token", "auth_" + "token = " + r("e5F6g7H8a1B2c3D4", 32)],
  ["valeur nommée private_key", "private_" + "key: " + r("MIIEvQIBADANBgkqhkiG9w0BAQEFAASC", 48)],
  ["valeur nommée secret_key", "SECRET_" + "KEY=" + r("q8W7e6R5t4Y3u2I1o0P9", 40)],
  ["valeur nommée api_secret", '"api_' + 'secret": "' + r("a1B2c3D4e5F6g7H8", 32) + '"'],
  ["valeur nommée app_secret", "app_" + "secret: " + r("K7mP2xQ9rT4vW8yZ3b", 32)],
  ["valeur nommée jwt_secret", "JWT_" + "SECRET=" + r("e5F6g7H8a1B2c3D4", 48)],
  ["valeur nommée npm_token", "NPM_" + "TOKEN=" + r("Za9Yb8Xc7Wd6Ve5Uf4Tg3", 36)],
  ["valeur nommée AccountKey", "DefaultEndpointsProtocol=https;AccountName=compta;Account" + "Key=" + r("Eby8vdM02xNOcqFlqUwJPLlmEtlCDXJ1OUzFT50uSRZ6", 88)],
  ["début encodé %3D", "token" + "%3D" + SK_LIVE],
  ["début encodé %22", "%22" + SK_LIVE + "%22"],
  ["début après token=", "?token=" + SK_LIVE],
  ["début après \\u0022", "\\u0022" + SK_LIVE],
  ["clé en pleine chasse", large(SK_LIVE)],
  ["clé coupée par une espace de largeur nulle", SK_LIVE.slice(0, 14) + "\u200B" + SK_LIVE.slice(14)],
  ["clé coupée par un trait d'union conditionnel", SK_LIVE.slice(0, 10) + "\u00AD" + SK_LIVE.slice(10)],
];

/** Ce qui ne doit jamais passer en classe A. */
const ORDINAIRES: [string, string][] = [
  ["identifiant de fichier", "Le fichier 1BxiMVs0XRA5nFMdKvBdBZjgmUUqptlbs74OgvE2upms est partagé."],
  ["identifiant de message", "Réponse au message 18c2f5a9b3e4d7f1 de ce matin."],
  ["identifiant d'appel d'outil", "toolu_01A09q90qw90lq917835lq9"],
  ["empreinte sha256", "empreinte 4b6899e72780f8cc144a73381f87d286f2797635ef506ce74a25f67391c0480f"],
  ["UUID", "dossier 550e8400-e29b-41d4-a716-446655440000"],
  ["adresse de page", "https://docs.google.com/document/d/1BxiMVs0XRA5nFMdKvBdBZjgmUUqptlbs74OgvE2upms/edit?usp=sharing"],
  ["phrase sur une clé", "ma clé sk- a expiré, il me faut une nouvelle clé d'API et un jeton Bearer"],
  ["en-tête PEM sans contenu", `Le fichier commence par ${PEM_DEBUT}, c'est normal ?`],
  ["chaîne de connexion d'exemple", "postgres://camille:${DB_MDP}@localhost:5432/app"],
  ["mot composé après sk-", "le desk-booking et le risk_assessment_2026"],
  ["pseudonymes du sas", "[PERSONNE_1] a envoyé [LIEN_2] à [COURRIEL_1] pour [TITULAIRE] ([NUMERO_3], [ORGANISATION_1])"],
  // La clé publiable sert dans une page web : elle n'est pas un secret.
  ["clé publiable", "pk_" + "live_" + r("51Hx7Ab2Cd4Ef6Gh8Ij0Kl", 32)],
  ["« Basic » suivi d'un mot", "Authorization: Basic information required for the trip"],
  ["« bearer » dans une phrase", "The bearer 2026/2027-annual-membership-card"],
  ["nom de fichier après sk-", "voir sk-2026-rapport-annuel-final.pdf"],
  ["adresse avec port et « @ » dans le chemin", "http://hote:8080/chemin/@x"],
  ["adresse avec port et e-mail dans la requête", "https://exemple.fr:443?email=camille@exemple.fr"],
  ["mot de passe masqué", "https://admin:•••••@nas.exemple.fr/partage"],
  ["valeur nommée d'exemple", 'api_key = "YOUR_API_KEY_HERE" et access_token=<jeton>'],
  ["valeur nommée secret_key d'exemple", 'secret_key = "YOUR_SECRET_KEY"'],
  ["valeur nommée api_secret d'une variable", "api_secret: ${API_SECRET}"],
  ["valeur nommée app_secret d'une variable", "app_secret=process.env.APP_SECRET"],
  ["valeur nommée jwt_secret en phrase", "jwt_secret: une-phrase-de-passe-longue"],
  ["valeur nommée npm_token d'un secret de CI", "npm_token: ${{ secrets.NPM_TOKEN }}"],
  ["mot « token » seul", "token=a8f3c2e1b7d9f0a4c6e2b8d1f3a5c7e9 et le token de suivi"],
  ["préfixes seuls", "les clés gsk_, GOCSPX-, xapp- et ya29. se renouvellent ; le fichier xapp-settings-production"],
  ["numéro et « AA »", "Le vol 12345678:AA12 part à 9h, le code AAB"],
  ["EAA court", "La norme EAA2025 s'applique à EAAbcd1234"],
  ["certificat public en base64", btoa("-----BEGIN " + "CERTIFICATE-----\n" + PEM_CORPS + "\n-----END CERTIFICATE-----\n")],
  [
    "mail en texte brut avec liens de suivi",
    JSON.stringify({
      de: "lettre@boutique.exemple.fr",
      sujet: "Nos nouveautés de décembre",
      mimeType: "text/plain",
      corps:
        "Bonjour Camille,\n\nDécouvrez nos nouveautés : https://click.boutique.exemple.fr/ls/click?upn=u001.Kd8Ls2Pq-7Hx3Mv&utm_source=lettre&utm_medium=email&utm_campaign=decembre-2026\n" +
        "Voir la version en ligne : https://boutique.exemple.fr/lettres/2026-12/vue?id=8f3a2b1c4d5e6f70&liste=nouveautes\n" +
        "Se désinscrire : https://boutique.exemple.fr/desinscription?liste=nouveautes&id=c9e2a71b\n\nÀ bientôt,\nL'équipe",
    }),
  ],
  [
    "événement d'agenda",
    JSON.stringify({
      id: "5ft4g7bq8djf0456afvbh5kds",
      iCalUID: "5ft4g7bq8djf0456afvbh5kds@google.com",
      etag: '"3412345678901234"',
      summary: "Point hebdo compta",
      start: { dateTime: "2026-12-08T10:00:00+01:00", timeZone: "Europe/Paris" },
      end: { dateTime: "2026-12-08T10:30:00+01:00", timeZone: "Europe/Paris" },
      htmlLink: "https://www.google.com/calendar/event?eid=NWZ0ZzRnN2JxOGRqZjA0NTZhZnZiaDVrZHMgY2FtaWxsZUBleGVtcGxlLmZy",
      attendees: [{ email: "camille@exemple.fr", responseStatus: "accepted" }],
    }),
  ],
  [
    "liens de réunion",
    "Rejoindre : https://meet.google.com/abc-defg-hij ou https://teams.microsoft.com/l/meetup-join/19%3ameeting_NjE2ZDQ3YjEtOGE5Mi00ZjRmLWI1YzUtOTk3MmQ2ZTU0MzIx%40thread.v2/0?context=%7b%22Tid%22%3a%2272f988bf-86f1-41af-91ab-2d7cd011db47%22%2c%22Oid%22%3a%22a1b2c3d4-e5f6-4a7b-8c9d-0e1f2a3b4c5d%22%7d",
  ],
];

/** Un lien de connexion porte un vrai accès : un jeton ou un identifiant de clé dans sa requête reste trouvé. */
const LIENS_A_JETON: [string, string][] = [
  ["lien de désinscription à JWT", "Se désinscrire : https://boutique.exemple.fr/desinscription?jeton=" + JWT],
  [
    "adresse présignée",
    "https://depot.exemple.fr/releve.pdf?X-Amz-Algorithm=AWS4-HMAC-SHA256&X-Amz-Credential=" + "AKIA" + r("Z7Q2XK4M9WPL3TNB", 16) + "%2F20261206%2Feu-west-3%2Fs3%2Faws4_request&X-Amz-Signature=" + r("4b6899e72780f8cc", 64),
  ],
];

describe("les clés d'API, jetons et clés privées", () => {
  it("chaque forme passe en classe A, raison « cle », dans le texte comme dans une phrase", () => {
    for (const [nom, cle] of CLES) {
      for (const t of [cle, `Voici ma clé : ${cle} merci`, `(${cle})`]) {
        expect(classer([t], true), nom).toEqual({ classe: "A", raisons: expect.arrayContaining(["cle"]) });
        expect(contientA(t), nom).toBe(true);
      }
      // Le journal ne garde que la raison, jamais la valeur.
      expect(JSON.stringify(classer([cle], true)), nom).not.toContain(cle.slice(4, 20));
    }
  });

  it("le contrôle de sortie les trouve dans le JSON échappé, après un retour à la ligne, une ou deux fois", () => {
    for (const [nom, cle] of CLES) {
      const une = JSON.stringify({ m: [{ role: "user", content: `Bonjour,\n${cle}\nCamille` }] });
      const deux = JSON.stringify({ m: [{ content: [{ type: "tool_result", content: JSON.stringify({ corps: `Ligne\n${cle}` }) }] }] });
      expect(une, nom).toContain("\\n");
      expect(contientA(une), nom).toBe(true);
      expect(contientA(deux), nom).toBe(true);
    }
  });

  it("un identifiant, une empreinte, une adresse, une phrase sur les clés ou un pseudonyme restent hors de la classe A", () => {
    for (const [nom, t] of ORDINAIRES) {
      expect(classer([t], true), nom).toEqual({ classe: "B", raisons: [] });
      expect(contientA(t), nom).toBe(false);
      expect(contientA(JSON.stringify({ m: `ligne\n${t}` })), nom).toBe(false);
    }
  });

  it("un jeton ou un identifiant de clé dans la requête d'un lien reste en classe A", () => {
    for (const [nom, t] of LIENS_A_JETON) expect(classer([t], true), nom).toEqual({ classe: "A", raisons: ["cle"] });
  });

  it("un en-tête d'autorisation écrit en JSON, puis échappé, reste trouvé", () => {
    const entete = JSON.stringify({ headers: { Authorization: "Basic " + btoa("camille:Tr0ub4dor-88") } });
    expect(contientA(entete)).toBe(true);
    expect(contientA(JSON.stringify({ m: entete }))).toBe(true);
  });

  it("un long texte fait de débuts de clés, sans clé entière, reste hors de la classe A (un mégaoctet)", () => {
    for (const t of [
      ("-eyJ" + "A".repeat(60)).repeat(16000),
      "-eyJ".repeat(250000),
      ("-sk-" + "a".repeat(60)).repeat(16000),
      "-sk-".repeat(250000),
      ("-xoxb-" + "a".repeat(60)).repeat(16000),
      ("Bearer " + "a/".repeat(30)).repeat(16000),
      ("http://u:" + "p".repeat(100)).repeat(8000),
      ("a://b:" + "p/".repeat(50)).repeat(9000),
      (PEM_DEBUT + " a".repeat(150)).repeat(3000),
      (PEM_DEBUT + ("A".repeat(39) + " ").repeat(8)).repeat(3000),
      "Authorization" + " \n".repeat(500000),
      "Authorization: Basic ".repeat(50000),
      ("Authorization: Basic " + btoa("\u00ff" + "b".repeat(1530)) + " ").repeat(480),
      ("LS0tLS1CRUdJTi" + "A".repeat(82) + " ").repeat(10000),
      ("api_key=" + "a-".repeat(20)).repeat(20000),
    ]) {
      const debut = Date.now();
      expect(contientA(t)).toBe(false);
      // Une seconde et demie au plus sur une machine au repos ; une lecture qui ne serait plus linéaire prendrait des minutes.
      expect(Date.now() - debut).toBeLessThan(8000);
    }
  }, 60_000);

  it("une clé après un tiret reste trouvée", () => {
    const nommees = new Map(CLES);
    for (const nom of ["sk- (projet)", "xoxb-", "xapp-", "AIza", "GOCSPX-", "ya29."]) expect(contientA("x-" + nommees.get(nom)), nom).toBe(true);
    expect(contientA("OPENAI-" + nommees.get("sk- (projet)"))).toBe(true);
  });

  it("l'instance retire aussi ces clés d'un message", () => {
    for (const [nom, cle] of CLES) expect(contientSecret(`Tiens, ${cle}`), nom).toBe(true);
  });

  it("un long message sans secret reste lu en entier, en un temps linéaire (un mégaoctet)", () => {
    for (const t of ["a-".repeat(500000), "a.".repeat(500000), "Authorization" + " \n".repeat(500000), "-eyJ".repeat(250000)]) {
      const debut = Date.now();
      expect(contientSecret(t)).toBe(false);
      expect(Date.now() - debut).toBeLessThan(2000);
    }
  }, 30_000);
});

const OUTILS = OUTILS_CLONE.map((o) => ({ nom: o.nom, description: o.description, schema: o.schema }));
const requete = (tache: string, nouveaux: Message[], fil?: string): RequeteModele => ({
  titulaire: "t_essai_cles",
  tache,
  gamme: "standard",
  niveau: "standard",
  systeme: "You are the user's personal AI clone.",
  outils: OUTILS,
  nouveaux,
  connus: [],
  langue: "fr",
  ...(fil ? { fil } : {}),
});

describe("une clé dans un résultat d'outil, à la passerelle", () => {
  beforeEach(viderJournaux);

  it("la tâche passe aux modèles maison, motif « classe-A:cle », et la clé ne part jamais à l'extérieur", async () => {
    const cle = "AKIA" + r("Z7Q2XK4M9WPL3TNB", 16);
    const tache = `tache-${crypto.randomUUID()}`;
    const r1 = await env.PASSERELLE.generer(requete(tache, [{ role: "titulaire", blocs: [{ type: "texte", texte: 'OUTIL chercher_mails {"requete":"serveur"}' }] }]));
    expect(r1).toMatchObject({ route: "exterieur", arret: "outils" });
    const [appel] = r1.blocs;
    if (appel.type !== "outil") throw new Error("un appel d'outil était attendu");
    const resultat = JSON.stringify([{ de: "ops@exemple.fr", sujet: "Accès", corps: `Bonjour,\nla clé du serveur : ${cle}\nBonne journée` }]);
    const r2 = await env.PASSERELLE.generer(requete(tache, [{ role: "titulaire", blocs: [{ type: "resultat", id: appel.id, contenu: resultat }] }], r1.fil));
    expect(r2).toMatchObject({ route: "maison", classe: "A", motif: "classe-A:cle" });
    const dehors = (await journal()).filter((x) => x.chemin === "/v1/messages" || /:generateContent$/.test(x.chemin));
    expect(dehors).toHaveLength(1);
    for (const x of dehors) expect(x.corps).not.toContain(cle);
  });
});
