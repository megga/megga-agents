// Le lot S2e du plan 29 (docs/clone-agent/29-plan-80-workflows.md, sections 4 et 5) : APPLICATIONS_CLE
// (commun/applications.ts) passe entier dans le fichier de son application, atelier/gabarits/catalogue/_applications/
// <application>.json. Le déplacement ne doit rien changer à ce que le clone, le relais et les Workers d'applications font
// d'une clé. Cet essai fige, avant le déplacement, tout ce que le code lit d'APPLICATIONS_CLE, sous une forme qui ne dépend
// pas de sa représentation (ni expression régulière, ni fonction, ni forme d'objet interne) :
// - chaque application, dans l'ordre : ses valeurs (id, nom, famille, genre de clé, sujet, hôtes, listes, accord...) et
//   chaque champ (nom, secret, valeurs, sorte, espaces, défaut, et la présence d'un champ déduit) ; applicationCle ;
// - les formes, par les rangs des sondes (test/applications-cle-s2e-sondes.ts) que cleValide accepte pour chaque champ, les
//   autres champs bons, avant et après cleNormalisee ; le nombre de sondes et leur empreinte ;
// - cleValide sur des clés mal bâties, cleNormalisee (blancs, espaces de WordPress, plan de DeepL) ;
// - actionPermise, auPlancherDeclare, champsExclusDe, relusDe, descriptionDe, modelePermis, modeleLiable, hotesDeLaCle ;
// - adresseSure, hoteSur, adressesJumelles, adresseJumelle ; liaisonApplications et workerApplications ;
// - les champs que GET /outils et la carte de connexion rendent à la console (fenetreCle).
// champValide et APPLICATIONS_ACCORD de la console sont figés par l'essai jumeau console/tests/clone-cle-s2e.test.ts, qui
// lit les sondes et la fenêtre de chaque application ici : le module de la console ne se lit pas dans ce tsconfig.
//
// L'attendu (test/applications-cle-s2e-avant.json) sort de l'exécution de ce code, jamais écrit à la main :
//   npx vitest run test/applications-cle-s2e.test.ts -u
// Sans « -u », un écart fait échouer l'essai ; en CI, un attendu absent aussi.

import { createHash } from "node:crypto";
import { describe, expect, it } from "vitest";
import {
  actionPermise,
  adresseJumelle,
  adressesJumelles,
  adresseSure,
  APPLICATIONS_CLE,
  applicationCle,
  auPlancherDeclare,
  champsExclusDe,
  cleNormalisee,
  cleValide,
  descriptionDe,
  hoteSur,
  hotesDeLaCle,
  liaisonApplications,
  modeleLiable,
  modelePermis,
  relusDe,
  workerApplications,
  type ApplicationCle,
} from "../commun/applications";
import { ECRITURES_CONTROLEES } from "../commun/ecritures";
import { batirForme } from "../commun/formes";
import { fenetreCle } from "../src/titulaire/tiers";
import { plages, sondesS2e, VALEURS } from "./applications-cle-s2e-sondes";

const SONDES = sondesS2e();
const empreinte = (s: string) => createHash("sha256").update(s).digest("hex");

/** Une valeur rendue en JSON sans rien perdre : undefined, une fonction, un Set s'écrivent aussi. */
const rendu = (v: unknown): unknown =>
  JSON.parse(
    JSON.stringify(v === undefined ? "§undefined" : v, (_k, x) =>
      x === undefined ? "§undefined" : typeof x === "function" ? "§fonction" : x instanceof Set ? { "§set": [...x] } : x,
    ),
  );

/** Une clé bonne de chaque application, champ par champ : la base sur laquelle un champ varie à la fois. */
const HEX40 = "0123456789abcdef0123456789abcdef01234567";
const EXEMPLES: Record<string, Record<string, string>> = {
  stripe: { secret_text: "rk_test_51HxAbCdEf" },
  notion: { accessToken: "ntn_abcdefgh12345678" },
  brevo: { secret_text: "xkeysib-abcdef0123456789" },
  mailerlite: { secret_text: "eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiIxIn0.c2lnbmF0dXJl" },
  klaviyo: { secret_text: "pk_abcdef123456" },
  close: { secret_text: "api_abc123.def456" },
  folk: { secret_text: "abcdefgh12345678" },
  pipedrive: { secret_text: "abcdefgh12345678" },
  clockify: { secret_text: "abcdefgh12345678" },
  deepl: { key: "123e4567-e89b-12d3-a456-426614174000:fx", type: "free" },
  pandadoc: { secret_text: "abcdefgh12345678" },
  invoiceninja: { base_url: "https://invoicing.co", access_token: "abcdefgh12345678" },
  odoo: { base_url: "https://erp.exemple-sa.ch", database: "ma_base", username: "admin@exemple-sa.ch", api_key: "abcdefgh12345678" },
  woocommerce: { baseUrl: "https://boutique.ch", consumerKey: `ck_${HEX40}`, consumerSecret: `cs_${HEX40}` },
  wordpress: { website_url: "https://site.ch", username: "Jean Dupont", password: "abcd1234efgh5678ijkl9012" },
  // Le lot A1 : Coda, après le déplacement.
  coda: { secret_text: "abcdefgh12345678" },
  // Le lot A3 : Freshservice, son adresse et sa clé.
  freshservice: { domain: "https://atelier.freshservice.com", api_key: "abcdefgh12345678" },
  // Le lot A5 : Chargebee, l'adresse de son site et sa clé.
  chargebee: { site: "https://atelier.chargebee.com", api_key: "abcdefgh12345678" },
  // Le lot A6 : Workable, l'adresse du compte et son jeton.
  workable: { account_url: "https://atelier.workable.com", access_token: "abcdefgh12345678" },
  // Le lot A7 : Formbricks, l'adresse du serveur et sa clé ; Ghost, l'adresse du site et les deux moitiés de sa clé.
  formbricks: { appUrl: "https://app.formbricks.com", apiKey: "abcdefgh12345678" },
  ghost: { site_url: "https://site.ch", admin_key_id: "6762f0a1b2c3d4e5f6a7b8c9", admin_key_secret: "ab".repeat(32) },
  toggl: { secret_text: "0123456789abcdef0123456789abcdef" },
  agence: { adresse: "https://courtiers.agence-essai.ch/v1", cle: "cle-essai-agence-0123456789-abcdefghij" },
};

/** Ce que le code lit d'une application, en valeurs : une liste absente reste distincte d'une liste vide. */
const decrite = (a: ApplicationCle) => ({
  id: a.id,
  nom: a.nom,
  famille: a.famille,
  genreCle: a.genreCle,
  sujet: a.sujet,
  lectureSeule: Boolean(a.lectureSeule),
  logo: a.logo,
  hotes: a.hotes,
  hoteDe: a.hoteDe ?? null,
  basic: a.basic ?? null,
  modeles: a.modeles ?? null,
  relus: a.relus ?? null,
  descriptions: a.descriptions ?? null,
  actionsAjoutees: a.actionsAjoutees ?? null,
  actionsExclues: a.actionsExclues ?? null,
  actionsDesWorkflows: a.actionsDesWorkflows ?? null,
  champsExclus: a.champsExclus ?? null,
  actionsSansTexte: a.actionsSansTexte ?? null,
  actionsAuPlancher: a.actionsAuPlancher ?? null,
  accord: Boolean(a.accord),
  champs: a.champs.map((x) => ({
    nom: x.nom,
    secret: x.secret,
    valeurs: x.valeurs ?? null,
    sorte: x.sorte ?? null,
    sansEspaces: Boolean(x.sansEspaces),
    espaces: Boolean(x.espaces),
    defaut: x.defaut ?? null,
    deduit: typeof x.deduit === "function",
  })),
});

/** cleValide sur des clés mal bâties, à partir de la bonne. */
function structures(a: ApplicationCle): Record<string, boolean> {
  const base = EXEMPLES[a.id];
  const noms = a.champs.map((x) => x.nom);
  const sans = (n: string) => Object.fromEntries(Object.entries(base).filter(([k]) => k !== n));
  const cas: [string, unknown][] = [
    ["base", base],
    ["base_inversee", Object.fromEntries(Object.entries(base).reverse())],
    ["vide", {}],
    ["en_trop", { ...base, extra: "abcdefgh12345678" }],
    ["en_trop_a_la_place", { ...sans(noms[0]), extra: base[noms[0]] }],
    ["prototype_seul", Object.create(base)],
    ["prototype_et_trop", Object.assign(Object.create({ [noms[0]]: base[noms[0]] }), { ...sans(noms[0]), extra: "abcdefgh12345678" })],
    ["proto_json", JSON.parse(JSON.stringify({ ...sans(noms[0]), __proto__x: base[noms[0]] }).replace("__proto__x", "__proto__"))],
    ["constructor_en_trop", { ...sans(noms[0]), constructor: base[noms[0]] }],
    ["null", null],
    ["undefined", undefined],
    ["chaine", base[noms[0]]],
    ["nombre", 42],
    ["vrai", true],
    ["tableau_vide", []],
    ["tableau", [base]],
    ["tableau_des_valeurs", Object.values(base)],
    ["map", new Map(Object.entries(base))],
  ];
  for (const n of noms)
    cas.push(
      [`sans:${n}`, sans(n)],
      [`nombre:${n}`, { ...base, [n]: 12345678 }],
      [`booleen:${n}`, { ...base, [n]: true }],
      [`null:${n}`, { ...base, [n]: null }],
      [`undefined:${n}`, { ...base, [n]: undefined }],
      [`tableau:${n}`, { ...base, [n]: [base[n]] }],
      [`objet:${n}`, { ...base, [n]: { valeur: base[n] } }],
      [`vide:${n}`, { ...base, [n]: "" }],
    );
  return Object.fromEntries(cas.map(([k, v]) => [k, cleValide(a, v)]));
}

/** cleNormalisee, et cleValide après elle, sur des clés à blancs, à espaces et à plan. */
function normalisations(a: ApplicationCle): [string, unknown, boolean][] {
  const base = EXEMPLES[a.id];
  const avec = (f: (v: string) => string) => Object.fromEntries(Object.entries(base).map(([k, v]) => [k, f(v)]));
  const uuid = "123e4567-e89b-12d3-a456-426614174000";
  const cas: [string, unknown][] = [
    ["base", base],
    ["blancs_autour", avec((v) => `  ${v}\n`)],
    ["tabulations_autour", avec((v) => `\t${v}\r\n`)],
    ["espaces_dedans", avec((v) => v.replace(/(.{4})/g, "$1 ").trim())],
    ["tabulation_dedans", avec((v) => (v.length > 4 ? `${v.slice(0, 4)}\t${v.slice(4)}` : v))],
    ["insecable_dedans", avec((v) => (v.length > 4 ? `${v.slice(0, 4)}\u00a0${v.slice(4)}` : v))],
    ["insecable_autour", avec((v) => `\u00a0${v}\u00a0`)],
    ["en_trop", { ...base, extra: "  a b  " }],
    ["nombre", Object.fromEntries(Object.keys(base).map((k) => [k, 12345678]))],
    ["null", null],
    ["tableau", [base]],
    ["chaine", " a "],
    ["deepl_fx_paid", { ...base, key: `${uuid}:fx`, type: "paid" }],
    ["deepl_sans_fx_free", { ...base, key: uuid, type: "free" }],
    ["deepl_fx_blancs", { ...base, key: ` ${uuid}:fx \n` }],
    ["deepl_FX", { ...base, key: `${uuid}:FX`, type: "free" }],
    ["deepl_fy", { ...base, key: `${uuid}:fy` }],
    ["deepl_cle_nombre", { ...base, key: 42, type: "free" }],
    ["deepl_cle_absente", Object.fromEntries(Object.entries(base).filter(([k]) => k !== "key"))],
    ["deepl_type_autre", { ...base, type: "pro" }],
    ["deepl_fx_seul", { ...base, key: ":fx" }],
    ["wordpress_six_groupes", { ...base, password: "abcd 1234 efgh 5678 ijkl 9012" }],
    ["wordpress_six_groupes_blancs", { ...base, password: "  abcd 1234 efgh 5678 ijkl 9012\n" }],
    ["wordpress_identifiant_espaces", { ...base, username: "  Jean   Dupont  " }],
  ];
  return cas.map(([k, v]) => {
    const n = cleNormalisee(a, v);
    return [k, rendu(n), cleValide(a, n)];
  });
}

/** Les noms d'actions essayés : ceux des listes de chaque application, des écritures contrôlées, et des voisins. */
function nomsActions(): string[] {
  const n = new Set<string>(["custom_api_call", "inconnue", "__proto__", "constructor", "toString", "hasOwnProperty", "", "list_posts ", "LIST_POSTS"]);
  for (const a of APPLICATIONS_CLE) {
    for (const l of [a.actionsAjoutees, a.actionsExclues, a.actionsSansTexte, a.actionsAuPlancher]) for (const x of l ?? []) n.add(x);
    for (const o of [a.relus, a.descriptions, a.champsExclus]) for (const x of Object.keys(o ?? {})) n.add(x);
  }
  for (const t of Object.values(ECRITURES_CONTROLEES)) for (const x of Object.keys(t)) n.add(x);
  return [...n].sort();
}

const CHAMPS_ESSAYES = ["domain", "order", "fields", "field_names", "method", "ids", "args", "kwargs", "values", "transaction_id", "__proto__", "constructor", "x"];

const MODELES: unknown[] = [
  "res.partner", "sale.order", "account.move", "x_custom.model", "ir.model", "ir", "irx.a", "ir.", "base.x", "base", "res.users", "res.users.apikeys",
  "res.users.apikeysx", "res.usersx", "res.groups", "res.groups.x", "mail.message", "mail", "mailx.a", "sms.sms", "mailing.mailing", "snailmail.letter",
  "whatsapp.message", "payment.transaction", "payment", "payment.provider", "account.payment", "account.payment.register", "account.paymentx",
  "account.batch.payment", "website", "website.page", "portal.wizard", "portal.wizard.user", "change.password.user", "bus.bus", "iap.account",
  "certificate.key", "ir.mail_server", "fetchmail.server", "pos.payment.method", "auth.oauth.provider", "res.config.settings", "Res.Partner", "res..partner",
  ".res", "res.", "", "a".repeat(128), "a".repeat(129), "res-partner", "res partner", 123, null, undefined, ["res.partner"],
];

const ADRESSES: unknown[] = [...VALEURS.filter((v) => /^(https?|ftp|HTTPS):|^\/\/|boutique\.ch/.test(v)), 42, null, undefined, {}, ["https://boutique.ch"]];

const JUMELLES: unknown[] = [
  "https://boutique.ch", "https://www.boutique.ch", "https://www.www.boutique.ch", "https://boutique.ch/wp", "https://www.boutique.ch/wp",
  "https://boutique.ch/", "https://Boutique.ch", "https://autre.ch", "https://www.autre.ch", "http://boutique.ch", "https://localhost", "https://www.localhost",
  "https://ww.boutique.ch", 42, null,
];

const REDIRECTIONS: [string, string, string | null | undefined][] = [
  ["https://boutique.ch", "https://boutique.ch/wp-admin/authorize-application.php", "https://www.boutique.ch/wp-admin/authorize-application.php"],
  ["https://www.boutique.ch", "https://www.boutique.ch/wp-admin/authorize-application.php", "https://boutique.ch/wp-admin/authorize-application.php"],
  ["https://boutique.ch/wp", "https://boutique.ch/wp/wp-json/", "https://www.boutique.ch/wp/wp-json/"],
  ["https://boutique.ch/wp", "https://boutique.ch/wp/wp-json/", "/wp/wp-json/"],
  ["https://boutique.ch", "https://boutique.ch/a?x=1", "https://www.boutique.ch/a?x=1"],
  ["https://boutique.ch", "https://boutique.ch/a?x=1", "https://www.boutique.ch/a?x=2"],
  ["https://boutique.ch", "https://boutique.ch/a", "https://www.boutique.ch/b"],
  ["https://boutique.ch", "https://boutique.ch/a", "http://www.boutique.ch/a"],
  ["https://boutique.ch", "https://boutique.ch/a", "https://www.boutique.ch:8443/a"],
  ["https://boutique.ch", "https://boutique.ch/a", "https://u:p@www.boutique.ch/a"],
  ["https://boutique.ch", "https://boutique.ch/a", "https://www.boutique.ch/a#x"],
  ["https://boutique.ch", "https://boutique.ch/a", "https://autre.ch/a"],
  ["https://boutique.ch", "https://boutique.ch/a", "https://www.www.boutique.ch/a"],
  ["https://boutique.ch", "https://boutique.ch/a", "//www.boutique.ch/a"],
  ["https://boutique.ch", "https://boutique.ch/a", "https://boutique.ch/a"],
  ["https://boutique.ch", "https://autre.ch/a", "https://www.autre.ch/a"],
  ["https://boutique.ch/", "https://boutique.ch/a", "https://www.boutique.ch/a"],
  ["https://boutique.ch", "pas une adresse", "https://www.boutique.ch/a"],
  ["https://boutique.ch", "https://boutique.ch/a", "https://[::1"],
  ["https://boutique.ch", "https://boutique.ch/a", null],
  ["https://boutique.ch", "https://boutique.ch/a", undefined],
  ["https://boutique.ch", "https://boutique.ch/a", ""],
  ["https://localhost", "https://localhost/a", "https://www.localhost/a"],
  ["https://www.boutique.ch/wp", "https://www.boutique.ch/wp/x", "https://boutique.ch/wp/x"],
  ["https://Boutique.ch", "https://boutique.ch/a", "https://www.boutique.ch/a"],
];

describe("S2e : APPLICATIONS_CLE figé avant le déplacement", () => {
  it("chaque application, ses champs, ses formes et ses règles donnent les mêmes résultats", async () => {
    // Une base bonne par application, exactement ses champs : sans elle, un champ ne peut pas varier seul.
    for (const a of APPLICATIONS_CLE) {
      expect(Object.keys(EXEMPLES[a.id] ?? {}).sort(), a.id).toEqual(a.champs.map((x) => x.nom).sort());
      expect(cleValide(a, EXEMPLES[a.id]), a.id).toBe(true);
      expect(cleValide(a, cleNormalisee(a, EXEMPLES[a.id])), a.id).toBe(true);
    }
    // Seize depuis le lot A1 (Coda), dix-sept depuis le lot A3 (Freshservice), dix-huit depuis le lot A5 (Chargebee),
    // dix-neuf depuis le lot A6 (Workable), vingt et un depuis le lot A7 (Formbricks et Ghost), vingt-deux depuis le lot A9
    // (Toggl Track), vingt-trois depuis le système de l'agence.
    expect(APPLICATIONS_CLE.length).toBe(23);

    const formes: Record<string, Record<string, { brute: (number | [number, number])[]; normalisee: (number | [number, number])[] }>> = {};
    for (const a of APPLICATIONS_CLE) {
      formes[a.id] = {};
      for (const x of a.champs) {
        const brute: number[] = [];
        const normalisee: number[] = [];
        SONDES.forEach((v, i) => {
          const cle = { ...EXEMPLES[a.id], [x.nom]: v };
          if (cleValide(a, cle)) brute.push(i);
          if (cleValide(a, cleNormalisee(a, cle))) normalisee.push(i);
        });
        formes[a.id][x.nom] = { brute: plages(brute), normalisee: plages(normalisee) };
      }
    }

    const noms = nomsActions();
    const ids = [...APPLICATIONS_CLE.map((a) => a.id), "inconnue", "__proto__", "constructor", "toString", "Stripe", "k-stripe", "", " stripe"];
    const adressesSures = SONDES.map((v) => adresseSure(v));
    const o = {
      sondes: { nombre: SONDES.length, empreinte: empreinte(SONDES.join("\u0000")) },
      ordre: APPLICATIONS_CLE.map((a) => a.id),
      applications: APPLICATIONS_CLE.map(decrite),
      applicationCle: Object.fromEntries(ids.map((id) => [id, applicationCle(id)?.id ?? null])),
      formes,
      structures: Object.fromEntries(APPLICATIONS_CLE.map((a) => [a.id, structures(a)])),
      normalisations: Object.fromEntries(APPLICATIONS_CLE.map((a) => [a.id, normalisations(a)])),
      actions: noms,
      actionPermise: Object.fromEntries(
        APPLICATIONS_CLE.map((a) => [a.id, { lecture: noms.filter((n) => actionPermise(a, n, true)), ecriture: noms.filter((n) => actionPermise(a, n, false)) }]),
      ),
      auPlancherDeclare: Object.fromEntries(ids.map((id) => [id, noms.filter((n) => auPlancherDeclare(id, n))])),
      champsExclusDe: Object.fromEntries(APPLICATIONS_CLE.map((a) => [a.id, Object.fromEntries(noms.map((n) => [n, champsExclusDe(a, n)]).filter(([, v]) => v.length))])),
      relusDe: Object.fromEntries(
        APPLICATIONS_CLE.map((a) => [a.id, Object.fromEntries(noms.map((n) => [n, relusDe(a, n)]).filter(([, v]) => Object.keys(v as object).length))]),
      ),
      relusDuPrototype: Object.fromEntries(APPLICATIONS_CLE.map((a) => [a.id, ["__proto__", "constructor", "toString"].map((n) => rendu(relusDe(a, n)))])),
      descriptionDe: Object.fromEntries(
        APPLICATIONS_CLE.map((a) => [
          a.id,
          Object.fromEntries(
            noms.flatMap((n) => CHAMPS_ESSAYES.map((c) => [`${n}.${c}`, descriptionDe(a, n, c)] as const)).filter(([, v]) => v !== undefined),
          ),
        ]),
      ),
      modeles: MODELES.map(rendu),
      modelePermis: Object.fromEntries(
        APPLICATIONS_CLE.map((a) => [
          a.id,
          {
            lecture: MODELES.map((m) => modelePermis(a, m, true)),
            ecriture: MODELES.map((m) => modelePermis(a, m, false)),
            liable: MODELES.map((m) => modeleLiable(a, m)),
          },
        ]),
      ),
      hotesDeLaCle: Object.fromEntries(
        APPLICATIONS_CLE.map((a) => {
          const base = EXEMPLES[a.id];
          const cas: [string, Record<string, string>][] = [["base", base]];
          if (a.hoteDe) {
            for (const v of ADRESSES) if (typeof v === "string") cas.push([v, { ...base, [a.hoteDe]: v }]);
            cas.push(["sans", Object.fromEntries(Object.entries(base).filter(([k]) => k !== a.hoteDe))]);
          }
          return [a.id, cas.map(([k, c]) => [k, rendu(hotesDeLaCle(a, c))])];
        }),
      ),
      adresseSure: ADRESSES.map((v) => [rendu(v), adresseSure(v), hoteSur(v)]),
      adresseSureSondes: {
        acceptees: plages(adressesSures.flatMap((v, i) => (v === null ? [] : [i]))),
        empreinte: empreinte(adressesSures.map((v) => v ?? "§null").join("\u0000")),
        hotes: empreinte(SONDES.map((v) => hoteSur(v) ?? "§null").join("\u0000")),
      },
      adressesJumelles: JUMELLES.flatMap((x, i) => JUMELLES.flatMap((y, j) => (adressesJumelles(x, y) ? [[i, j]] : []))),
      jumelles: JUMELLES.map(rendu),
      adresseJumelle: REDIRECTIONS.map(([a, d, l]) => [a, d, rendu(l), adresseJumelle(a, d, l)]),
      familles: Object.fromEntries(APPLICATIONS_CLE.map((a) => [a.id, [liaisonApplications(a.famille), workerApplications(a.famille)]])),
      fenetre: Object.fromEntries(
        // Lot S2e (choix de Julien du 14.12.2026) : la déclaration de la forme (« forme ») s'ajoute aux champs rendus ; la fenêtre d'avant se compare sans elle.
        [...APPLICATIONS_CLE.map((a) => `k-${a.id}`), "stripe", "k-inconnue", "k-__proto__", "k-constructor", "k-"].map((s) => [s, rendu(JSON.parse(JSON.stringify(fenetreCle(s) ?? null, (k, v) => (k === "forme" ? undefined : v))))]),
      ),
    };
    await expect(`${JSON.stringify(o, null, 1)}\n`).toMatchFileSnapshot("./applications-cle-s2e-avant.json");
  });

  // Lot S2e : la déclaration rendue à la console (fenetreCle, « forme ») bâtit une expression qui accepte exactement les
  // sondes que cleValide accepte pour ce champ, les autres champs bons ; un champ sans déclaration n'en rend aucune.
  it("la forme bâtie depuis la déclaration rendue accepte les mêmes sondes que cleValide", () => {
    const refus = (motif: string): never => {
      throw new Error(motif);
    };
    let declarees = 0;
    for (const a of APPLICATIONS_CLE) {
      const vus = fenetreCle(`k-${a.id}`)!.champs;
      for (const x of a.champs.filter((c) => !c.deduit)) {
        const vu = vus.find((c) => c.nom === x.nom)!;
        expect(vu.forme !== undefined, `${a.id}.${x.nom}`).toBe(x.forme !== undefined);
        if (!vu.forme) continue;
        declarees++;
        expect(JSON.parse(JSON.stringify(vu.forme)), `${a.id}.${x.nom}`).toEqual(vu.forme);
        const re = batirForme(vu.forme, true, refus);
        const parForme = SONDES.flatMap((v, i) => (re.test(v) ? [i] : []));
        const parCle = SONDES.flatMap((v, i) => (cleValide(a, { ...EXEMPLES[a.id], [x.nom]: v }) ? [i] : []));
        expect(parForme, `${a.id}.${x.nom}`).toEqual(parCle);
      }
    }
    // A7 : les deux moitiés de la clé d'administration de Ghost.
    // Le système de l'agence : sa clé.
    expect(declarees).toBe(12);
  });
});
