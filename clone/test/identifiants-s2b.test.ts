// Le lot S2b du plan 29 (docs/clone-agent/29-plan-80-workflows.md, sections 4 et 6) : les formes d'identifiants passent en
// genres paramétrés, déclarés dans les fichiers atelier/gabarits/catalogue/_applications/<application>.json ; les formes
// nommées restent en code. Une forme garde ce qu'un geste accepte d'une valeur venue d'un modèle ou d'un tiers : aucune ne
// doit accepter plus après le passage, ni moins. Cet essai fige, avant le déplacement, sur un jeu fixe de sondes :
// - pour chaque chemin d'une correspondance livrée (table des gestes et cellules des fichiers d'applications), le nom de sa
//   forme (formeDe) ;
// - pour chaque forme qu'une correspondance livrée nomme, les rangs des sondes qu'elle accepte (FORMES_FERMEES[f].test), et
//   ce que rend uuidAvecTirets sur chaque UUID accepté. Les rangs s'écrivent en plages, pour un attendu court.
//
// L'attendu (test/identifiants-s2b-avant.json) sort de l'exécution de ce code, jamais écrit à la main :
//   npx vitest run test/identifiants-s2b.test.ts -u
// Sans « -u », un écart fait échouer l'essai ; en CI, un attendu absent aussi.

import { createHash } from "node:crypto";
import { describe, expect, it } from "vitest";
import { CELLULES, type Correspondance, FORMES_FERMEES, formeDe, GESTES, uuidAvecTirets } from "../commun/gestes";

/** Les signes essayés, seuls ou répétés : lettres, chiffres, ponctuation, espaces, fins de ligne, invisibles, homoglyphes. */
const SIGNES = [
  "a", "A", "z", "Z", "f", "F", "g", "G", "0", "9", "_", "-", ".", "~", "/", ":", "@", " ", "+", "%", "#", "?", "(", ")", "'", "’",
  "é", "́", "\n", "\r", "\t", "​", " ", "⠀", "ㅤ", "０", "١", "ｍ", "\"", "\\", ",", "&", "$", "€", "😀", "<",
];
const LONGUEURS = [...Array.from({ length: 71 }, (_, i) => i), 99, 100, 101, 127, 128, 129, 199, 200, 201, 253, 254, 255, 256, 299, 300, 301];
/** Les débuts essayés devant un corps : les préfixes des formes d'aujourd'hui, leurs voisins, et rien. */
const DEBUTS = ["", "du_", "dp_", "dx_", "du", "dp", "DU_", "app", "apx", "APP", "tbl", "tbx", "ck_", "https://", "http://", "sc-domain:", "properties/", "-", "."];
const LONGUEURS_CORPS = [0, 1, 2, 5, 6, 7, 8, 9, 10, 11, 13, 14, 15, 16, 17, 24, 25, 26, 31, 32, 33, 37, 38, 39, 40, 63, 64, 65, 99, 100, 101];
/** Un corps de n signes tirés en boucle d'un alphabet. */
const corps = (alphabet: string, n: number) => Array.from({ length: n }, (_, i) => [...alphabet][i % [...alphabet].length]).join("");
const ALPHABETS = ["a", "A", "0", "f", "aZ9", "0123456789abcdef", "0123456789ABCDEF", "a-b", "a.b", "a_b", "ab~", "a b", "a/b", "é9"];
/** Des valeurs de chaque forme d'aujourd'hui, bonnes et voisines, que les sondes reprennent aussi abîmées. */
const VALEURS = [
  // UUID
  "123e4567-e89b-12d3-a456-426614174000", "123E4567-E89B-12D3-A456-426614174000", "123e4567e89b12d3a456426614174000", "123e4567-e89b-12d3-a456-42661417400",
  "123e4567-e89b-12d3-a456-4266141740000", "123e4567e89b-12d3-a456-426614174000", "{123e4567-e89b-12d3-a456-426614174000}", "123g4567-e89b-12d3-a456-426614174000",
  "123e4567_e89b_12d3_a456_426614174000", "00000000-0000-0000-0000-000000000000", "ffffffff-ffff-ffff-ffff-ffffffffffff",
  // Stripe
  "du_1MtJUT2eZvKYlo2CNaw2HvEv", "dp_1MtJUT2eZvKYlo2C", "du_12345678", "du_1234567", "dp_" + "a".repeat(64), "dp_" + "a".repeat(65), "di_1MtJUT2eZvKYlo2C",
  // Typeform, Mailchimp
  "u6nXL7", "u6nXL", "abcdefghijklmnop", "abcdefghijklmnopq", "a1b2c3d4e5", "A1B2C3D4E5", "a1b2c3d4e", "a1b2c3d4e5f", "a1b2c3d4eg",
  // GitHub
  "megga", "megga-labs", "-megga", "megga-", "m", "a".repeat(39), "a".repeat(40), "megga.labs", ".", "..", "...", ".github", "a.b", "a..b", "_", "-", "megga_labs",
  // Airtable
  "appABCDEFGHIJKLMN", "appABCDEFGHIJKLM", "appABCDEFGHIJKLMNO", "tblABCDEFGHIJKLMN", "tblABCDEFGHIJKLM", "Contacts", "Ma table", "l'été (2026)", "Clients – 2026",
  "a)", "(a", "a.", "a/b", "a?b", "a#b", "a%b", "a​b", "é", "é", "á", "́a", "Table 1", "a".repeat(100), "a".repeat(101), "Table’s", "a_b-c",
  // Search Console
  "https://example.com/", "https://www.example.com/", "http://example.com/", "sc-domain:example.com", "https://Example.com/", "https://example.com",
  "https://example.com/a/b", "https://example.com/a/b/", "https://example.com/a/../", "https://example.com/./", "https://example.com//a", "https://example.com/%2e%2e/",
  "https://exa mple.com/", "https://example.com:80/", "https://example.com/?q=1", "https://example.com/#x", "https://-a.com/", "https://a-.com/", "https://1a.com/",
  "https://a.1com/", "https://localhost/", "sc-domain:localhost", "sc-domain:Example.com", "sc-domain:example.com/", "ftp://example.com/", "https://example.com/a~b_c.d-e",
  "https://" + "a".repeat(63) + ".com/", "https://" + "a".repeat(64) + ".com/", "https://example.com/" + "a".repeat(279), "https://example.com/" + "a".repeat(281),
  // PandaDoc
  "aBcDeFgHiJkLmNoP", "aBcDeFgHiJkLmNo", "a".repeat(32), "a".repeat(33), "a@b.co", "a@b.c", "a.b+c@x-y.com", "@b.co", "a@-b.co", "a@b", "a@b.co.", "a b@c.co", "a%b@c.co",
  "a".repeat(64) + "@b.co", "a".repeat(65) + "@b.co", "Signataire", "Client 1", "client.1", "l'acheteur", "a ", " a", "a  b", "Rôle", "a​",
  // Chiffres
  "1", "12", "1234567890", "9".repeat(20), "9".repeat(21), "-1", "1.5", "1e3", "١٢٣",
  // Coda (lot A1), à la fin : les rangs des sondes d'avant ne bougent pas.
  "canvas-IjkLmnO", "canvas-a", "canvas-", "Canvas-IjkLmnO", "canvas-Ijk_Lm-nO", "AbCDeFGH",
  // W15, à la fin : une ligne d'Airtable, une table et une ligne de Coda.
  "recAbCdEfGh123456", "recAbCdEfGh12345", "recAbCdEfGh1234567", "RECAbCdEfGh123456", "recAbCdEfGh12345_",
  "grid-Clients1", "table-a", "grid-", "Grid-Clients1", "grid-Cli_ents-1", "i-Ab12Cd", "i-", "I-Ab12Cd", "i-Ab_12-Cd",
  // W16, à la fin : une fiche et une affaire de Salesforce, une étape de HubSpot, une fiche de HubSpot et de Capsule.
  "0035g00000AbCdE", "0065g00000AbCdE", "0035g00000AbCdEAAZ", "0035g00000Ab", "0035g00000A", "003", "0045g00000AbCdE", "0035g00000AbC-E",
  "appointmentscheduled", "closedwon", "qualified_to_buy", "Closed Won", "closed-won", "12345678901", "123456789012345", "1234567890123456",
  // A4, à la fin : un compte Meta Ads, un annonceur TikTok Ads, une communauté Reddit.
  "act_120210000000000001", "act_0120210000000001", "act_", "ACT_1202", "act_12021a", "7012345678901234567", "boulangerie_geneve", "r/boulangerie", "ab",
  // W19, à la fin : un établissement Google Business Profile, bon et voisin.
  "accounts/1234567890123456789/locations/9876543210987654321", "accounts/1/locations/1", "accounts/0123/locations/45", "accounts/12/locations/34/reviews",
  "accounts/12/locations/", "locations/1234567890", "Accounts/12/locations/34", "accounts/12//locations/34", "accounts/12/location/34",
  "accounts/" + "1".repeat(25) + "/locations/1", "accounts/" + "1".repeat(26) + "/locations/1",
  // G, à la fin : l'adresse d'un classeur et d'un document Google, bonnes et voisines, et le nom d'un onglet.
  "https://docs.google.com/spreadsheets/d/1BxiMVs0XRA5nFMdKvBdBZjgmUUqptlbs74OgvE2upms/edit#gid=0", "https://docs.google.com/spreadsheets/d/1BxiMVs0XRA5nFMdKvBdBZjgmUUqptlbs74OgvE2upms",
  "http://docs.google.com/spreadsheets/d/1BxiMVs0XRA5nFMdKvBdBZjgmUUqptlbs74OgvE2upms", "https://drive.google.com/open?id=1BxiMVs0XRA5nFMdKvBdBZjgmUUqptlbs74OgvE2upms",
  "https://docs.google.com/spreadsheets/d/1BxiMVs0XRA5nFMdKvBdBZjgmUUqptlbs74OgvE2upms/edit?resourcekey=0-a", "https://docs.google.com/document/d/1BxiMVs0XRA5nFMdKvBdBZjgmUUqptlbs74OgvE2upms/edit",
  "https://docs.google.com/document/d/e/2PACX-1BxiMVs0XRA5nFMdKvBdBZjgmUUqptlbs74OgvE2upms/pub", "Feuille 1", "Feuille'1", "A!B",
];

/** Les sondes, toujours dans le même ordre : chaque signe répété, chaque début devant chaque corps, chaque valeur abîmée. */
function sondes(): string[] {
  const s: string[] = [];
  for (const c of SIGNES) for (const n of LONGUEURS) s.push(c.repeat(n));
  for (const d of DEBUTS) for (const a of ALPHABETS) for (const n of LONGUEURS_CORPS) s.push(d + corps(a, n));
  for (const v of VALEURS) {
    s.push(v, `${v}\n`, `\n${v}`, ` ${v}`, `${v} `, v.toUpperCase(), v.toLowerCase(), v.slice(1), v.slice(0, -1), v.normalize("NFD"));
    for (const c of SIGNES) s.push(v + c, c + v, v.slice(0, Math.floor(v.length / 2)) + c + v.slice(Math.floor(v.length / 2)));
  }
  return s;
}
const SONDES = sondes();

/** Les chemins des correspondances livrées, et la forme de chacun ; les formes des cellules, par application. */
function chemins(): { chemins: [string, string, string, string][]; formes: string[] } {
  const l: [string, string, string, string][] = [];
  for (const [geste, g] of GESTES)
    for (const [app, c] of Object.entries(g.applications)) {
      const tous = new Set<string>(Object.values((c as Correspondance).champs));
      for (const [k, v] of Object.entries(c)) if (Array.isArray(v)) for (const x of v) if (typeof x === "string") tous.add(x);
      for (const ch of [...tous].sort()) {
        const f = formeDe(c as Correspondance, ch);
        if (f) l.push([geste, app, ch, f]);
      }
    }
  for (const [app, d] of Object.entries(CELLULES)) for (const [ch, f] of Object.entries(d.formes)) l.push(["(cellules)", app, ch, f]);
  return { chemins: l, formes: [...new Set(l.map((x) => x[3]))].sort() };
}

/** Des rangs croissants écrits en plages : [début, fin] pour une suite, le rang seul sinon. */
const plages = (r: number[]): (number | [number, number])[] => {
  const p: (number | [number, number])[] = [];
  for (let i = 0; i < r.length; ) {
    let j = i;
    while (j + 1 < r.length && r[j + 1] === r[j] + 1) j++;
    p.push(j > i ? [r[i], r[j]] : r[i]);
    i = j + 1;
  }
  return p;
};

describe("S2b : les formes d'identifiants figées avant le déplacement", () => {
  it("chaque forme livrée accepte et refuse les mêmes sondes, et chaque chemin livré garde sa forme", async () => {
    const { chemins: l, formes } = chemins();
    expect(formes.length).toBeGreaterThanOrEqual(12);
    const acceptees: Record<string, number[]> = {};
    for (const f of formes) {
      const re = (FORMES_FERMEES as Record<string, RegExp>)[f];
      acceptees[f] = SONDES.flatMap((v, i) => (re.test(v) ? [i] : []));
      // Une forme qui accepte une sonde doit en refuser d'autres, et accepter une valeur au moins.
      expect(acceptees[f].length, f).toBeGreaterThan(0);
      expect(acceptees[f].length, f).toBeLessThan(SONDES.length);
    }
    const uuids = (acceptees.uuids ?? []).map((i) => [SONDES[i], uuidAvecTirets(SONDES[i])]);
    const o = {
      sondes: { nombre: SONDES.length, empreinte: createHash("sha256").update(SONDES.join("\u0000")).digest("hex") },
      chemins: l,
      acceptees: Object.fromEntries(Object.entries(acceptees).map(([f, r]) => [f, plages(r)])),
      uuids,
    };
    await expect(`${JSON.stringify(o, null, 1)}\n`).toMatchFileSnapshot("./identifiants-s2b-avant.json");
  });
});
