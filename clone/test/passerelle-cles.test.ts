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
  ["JWT", "eyJ" + "hbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9" + ".ey" + "JzdWIiOiIxMjM0NTY3ODkwIiwibmFtZSI6IkNhbWlsbGUifQ" + "." + r("SflKxwRJSMeKKF2QT4fwpMeJf36POk6yJV_adQssw5c", 43)],
  ["bloc PEM", `${PEM_DEBUT}\n${PEM_CORPS}\n${PEM_CORPS}\n-----END PRIVATE KEY-----`],
  ["bloc PEM (OpenSSH)", "-----BEGIN OPENSSH " + `PRIVATE KEY-----\n${PEM_CORPS}\n-----END OPENSSH PRIVATE KEY-----`],
  ["chaîne de connexion", "postgres://camille:" + "Tr0ub4dor-88" + "@db.exemple.fr:5432/compta"],
  ["adresse avec mot de passe", "https://admin:" + "Soleil-2026!" + "@nas.exemple.fr/partage"],
  ["Authorization: Bearer", "Authorization: Bearer " + r("Xk2Lm9Pq4Rs7Tu1Vw", 40)],
  ["Bearer seul", "le jeton : Bearer " + r("q1W2e3R4t5Y6u7I8o9P0", 32)],
  ["Authorization: Basic", "Authorization: Basic " + btoa("camille:Tr0ub4dor-88")],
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

  it("un en-tête d'autorisation écrit en JSON, puis échappé, reste trouvé", () => {
    const entete = JSON.stringify({ headers: { Authorization: "Basic " + btoa("camille:Tr0ub4dor-88") } });
    expect(contientA(entete)).toBe(true);
    expect(contientA(JSON.stringify({ m: entete }))).toBe(true);
  });

  it("un long texte fait de débuts de clés, sans clé entière, reste hors de la classe A (un mégaoctet)", () => {
    for (const t of [
      ("-eyJ" + "A".repeat(60)).repeat(16000),
      ("-sk-" + "a".repeat(60)).repeat(16000),
      ("-xoxb-" + "a".repeat(60)).repeat(16000),
      ("Bearer " + "a/".repeat(30)).repeat(16000),
      ("http://u:" + "p".repeat(100)).repeat(8000),
      (PEM_DEBUT + " a".repeat(150)).repeat(3000),
    ]) {
      expect(contientA(t)).toBe(false);
    }
  });

  it("l'instance retire aussi ces clés d'un message", () => {
    for (const [nom, cle] of CLES) expect(contientSecret(`Tiens, ${cle}`), nom).toBe(true);
  });
});

const OUTILS = OUTILS_CLONE.map((o) => ({ nom: o.nom, description: o.description, schema: o.schema }));
const requete = (nouveaux: Message[], fil?: string): RequeteModele => ({
  titulaire: "t_essai_cles",
  tache: `tache-${crypto.randomUUID()}`,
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
    const r1 = await env.PASSERELLE.generer(requete([{ role: "titulaire", blocs: [{ type: "texte", texte: 'OUTIL chercher_mails {"requete":"serveur"}' }] }]));
    expect(r1).toMatchObject({ route: "exterieur", arret: "outils" });
    const [appel] = r1.blocs;
    if (appel.type !== "outil") throw new Error("un appel d'outil était attendu");
    const resultat = JSON.stringify([{ de: "ops@exemple.fr", sujet: "Accès", corps: `Bonjour,\nla clé du serveur : ${cle}\nBonne journée` }]);
    const r2 = await env.PASSERELLE.generer(requete([{ role: "titulaire", blocs: [{ type: "resultat", id: appel.id, contenu: resultat }] }], r1.fil));
    expect(r2).toMatchObject({ route: "maison", classe: "A", motif: "classe-A:cle" });
    const dehors = (await journal()).filter((x) => x.chemin === "/v1/messages" || /:generateContent$/.test(x.chemin));
    expect(dehors).toHaveLength(1);
    for (const x of dehors) expect(x.corps).not.toContain(cle);
  });
});
