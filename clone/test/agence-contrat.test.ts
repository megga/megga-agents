// Le système de l'agence (applications/sources/agence), face au faux service de test/faux-modeles.js : ses actions dans le sas
// (toutes gardées avec tous leurs champs, une lecture « lire », une écriture « engager »), les gestes recomposés comparés aux
// schémas du service, recopiés ici en valeurs, les réponses, la seconde demande après une réponse perdue, et l'identifiant du
// « oui » exigé des seules écritures.

import { env } from "cloudflare:test";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { agence } from "../applications/sources/agence/src";
import { actions } from "../applications/sources/agence/src/actions";
import { executer } from "../applications/src/moteur";
import { type Appel, sortieFiltree } from "../applications/src/sortie";
import { applicationCle, type ApplicationsRpc, type IssueDepot, liaisonApplications } from "../commun/applications";
import { garder } from "../commun/outils-gardes";
import type { RelaisRpc } from "../commun/relais";
import { deposerFichier } from "../relais/src/applications";
import { journal, viderJournaux } from "./c3-outils";

type Json = Record<string, any>;
/** Un objet du service : ses champs (« * » à la fin, obligatoire), chacun un type, des valeurs, une liste ou un objet. */
type Forme = { [champ: string]: unknown };
const T = "texte";
const E = "entier";
const N = "nombre";
const B = "oui ou non";
const TRANSACTIONS = ["vente", "location"];
const MONNAIES = ["CHF", "EUR", "USD", "GBP"];
const PERIODES = ["mois", "semaine", "nuit"];
const STATUTS = ["active", "en_attente", "suspendue", "conclue"];
const PROVENANCES = ["courtier", "dehors"];
const BIEN: Forme = { type_bien: ["appartement", "maison", "villa", "chalet", "attique", "terrain", "commercial", "autre"], transaction: TRANSACTIONS, commune: T, pays: T, prix: E, monnaie: MONNAIES, periode: PERIODES, prix_affiche: B, chambres: N, pieces: N, salles_de_bain: N, surface: N, terrain: N, places_de_parc: E, atouts: { liste: ["vue_lac", "vue_montagne", "piscine", "jardin", "terrasse", "balcon", "ascenseur", "garage", "parking", "cheminee", "cave", "meuble"] }, fr: { titre: T, accroche: T, description: T }, en: { titre: T, accroche: T, description: T }, adresse: T };
const BIEN_REQUIS: Forme = { "type_bien*": ["appartement", "maison", "villa", "chalet", "attique", "terrain", "commercial", "autre"], "transaction*": TRANSACTIONS, "commune*": T, "pays*": T, prix: E, monnaie: MONNAIES, periode: PERIODES, prix_affiche: B, chambres: N, pieces: N, salles_de_bain: N, surface: N, terrain: N, places_de_parc: E, atouts: { liste: ["vue_lac", "vue_montagne", "piscine", "jardin", "terrasse", "balcon", "ascenseur", "garage", "parking", "cheminee", "cave", "meuble"] }, fr: { titre: T, accroche: T, description: T }, en: { titre: T, accroche: T, description: T }, adresse: T };
const CONTRAT: Record<string, Forme> = {
  lister_recherches: { nom: T, statut: STATUTS, page: E },
  lire_recherche: { "recherche*": T },
  enregistrer_recherche: { recherche: T, client: { nom: T, prenom: T, telephone: T, email: T, direct: B, apporteur: T }, criteres: { transaction: TRANSACTIONS, types: { liste: ["appartement", "villa", "maison", "chalet", "terrain", "immeuble", "hotel", "bureau"] }, communes: { liste: T }, quartiers: { liste: T }, surface_min: E, terrain_min: E, chambres_min: E, chambres_max: E, salles_de_bain_min: E, budget_min: E, budget_ideal: E, budget_max: E, monnaie: MONNAIES, periode: PERIODES, renovation: B, budget_hors_renovation: E, budget_renovation: E, indispensables: { liste: T }, redhibitoires: { liste: T }, piscine: ["piscine", "piscinable"], parking: E, garage: E, delai: ["immediat", "3_mois", "6_mois", "flexible"], delai_avant: T, financement: ["confirme", "a_confirmer"], hors_marche: B }, suivi: { statut: STATUTS, dernier_contact: T, relance: T }, effacer: { liste: T } },
  supprimer_recherche: { "recherche*": T },
  lire_correspondances: { "recherche*": T, page: E },
  lister_notes: { bien: T, recherche: T, groupe: T, corbeille: B, page: E },
  lire_note: { "note*": T, depuis: E, signe: E },
  ajouter_note: { "texte*": T, "venu_de*": PROVENANCES, biens: { liste: T }, recherches: { liste: T }, groupe: T },
  completer_note: { "note*": T, "texte*": T, "venu_de*": PROVENANCES },
  ranger_note: { "note*": T, groupe: T, sortir: B },
  creer_groupe: { "nom*": T, "notes*": { liste: T } },
  retirer_note: { "note*": T },
  restaurer_note: { "note*": T },
  lister_annonces: { mots: T, commune: T, etat: ["publique", "privee", "archivee", "corbeille"], miennes: B, page: E },
  lire_annonce: { "reference_bien*": T, langue: ["fr", "en"] },
  lire_bien_prive: { "reference_bien*": T },
  controler_annonce: { ...BIEN, reference_bien: T, effacer: { liste: ["prix", "chambres", "pieces", "salles_de_bain", "surface", "terrain", "places_de_parc", "atouts", "adresse", "fr.titre", "fr.accroche", "fr.description", "en.titre", "en.accroche", "en.description"] }, forme_seule: B, texte: T, proprietaire: { "nom*": T, prenom: T, telephone: T, email: T, adresse: T }, sources: { liste: T } },
  creer_annonce: { ...BIEN_REQUIS, reference_bien: T },
  modifier_annonce: { ...BIEN, "reference_bien*": T, "version*": E, effacer: { liste: ["prix", "chambres", "pieces", "salles_de_bain", "surface", "terrain", "places_de_parc", "atouts", "adresse", "fr.titre", "fr.accroche", "fr.description", "en.titre", "en.accroche", "en.description"] }, forme_seule: B },
  masquer_annonce: { "reference_bien*": T, "masquer*": B, version: E },
  archiver_annonce: { "reference_bien*": T, "archiver*": B },
  supprimer_annonce: { "reference_bien*": T, "supprimer*": B },
  enregistrer_proprietaire: { "reference_bien*": T, "version*": E, proprietaire: { "nom*": T, prenom: T, telephone: T, email: T, adresse: T }, retirer: B },
  enregistrer_mandat: { "reference_bien*": T, "version*": E, mandat: { "mode*": ["direct", "partage"], agence: T, agent: T, contact: T }, retirer: B },
  lister_medias: { "reference_bien*": T },
  ajouter_photos: { "reference_bien*": T, "fichiers*": { liste: T } },
  ordonner_photos: { "reference_bien*": T, "version*": E, "photos*": { liste: T } },
  retirer_photos: { "reference_bien*": T, "photos*": { liste: T } },
  retirer_document: { "reference_bien*": T, "document*": T },
  ajouter_video: { "reference_bien*": T, fichier: T, lien: T, titre: T, titre_en: T },
  retirer_video: { "reference_bien*": T, "video*": T },
};

/** L'écriture d'une recherche, offerte en trois actions. */
const GESTE: Record<string, string> = { creer_recherche: "enregistrer_recherche", modifier_criteres: "enregistrer_recherche", modifier_client: "enregistrer_recherche" };
const LECTURES = ["controler_annonce", "lire_annonce", "lire_bien_prive", "lire_correspondances", "lire_note", "lire_recherche", "lister_annonces", "lister_medias", "lister_notes", "lister_recherches"];
const DETRUISENT = ["enregistrer_mandat", "enregistrer_proprietaire", "retirer_document", "retirer_photos", "retirer_video", "supprimer_recherche"];

const CLE = { adresse: "https://courtiers.agence-essai.ch/v1", cle: "cle-essai-agence-0123456789-abcdefghij" };
const OUI = "identifiant-du-oui-essai-1";
const worker = () => (env as unknown as { APPLICATIONS_ESSAI_B: ApplicationsRpc }).APPLICATIONS_ESSAI_B;
const faire = (action: string, args: Json = {}, oui?: string) => worker().executer({ application: "agence", action, cle: CLE, arguments: args, ...(oui ? { oui } : {}) });
const regler = (d: Json) => env.FAUX.fetch("https://x/__applications", { method: "POST", body: JSON.stringify(d) });
type Recue = { chemin: string; geste: string; args: Json; accord?: string };
const recues = async (): Promise<Recue[]> =>
  ((await journal()) as (Json & { chemin: string })[]).filter((x) => x.hote === "courtiers.agence-essai.ch").map((x) => {
    const p = JSON.parse(x.corps).params;
    return { chemin: x.chemin, geste: p.name, args: p.arguments, ...(x.accord ? { accord: x.accord } : {}) };
  });
const erreurDe = (p: Promise<unknown>) => p.then(() => "", (x: Error) => x.message);
const ecrit = (action: string) => !LECTURES.includes(action);

/** Ce qui sépare une valeur envoyée du schéma du service ; rien si elle le suit. */
function ecarts(v: unknown, f: unknown, ou: string): string[] {
  if (f === T) return typeof v === "string" ? [] : [`${ou} : texte`];
  if (f === E) return Number.isInteger(v) ? [] : [`${ou} : entier`];
  if (f === N) return typeof v === "number" ? [] : [`${ou} : nombre`];
  if (f === B) return typeof v === "boolean" ? [] : [`${ou} : booléen`];
  if (Array.isArray(f)) return f.includes(v) ? [] : [`${ou} : ${String(v)} hors de la liste`];
  const o = f as Forme;
  if (Object.keys(o).length === 1 && "liste" in o) return Array.isArray(v) ? v.flatMap((x, i) => ecarts(x, o.liste, `${ou}[${i}]`)) : [`${ou} : liste`];
  if (!v || typeof v !== "object" || Array.isArray(v)) return [`${ou} : objet`];
  const champs = new Map(Object.keys(o).map((k) => [k.replace(/\*$/, ""), k]));
  return [
    ...Object.keys(o).filter((k) => k.endsWith("*") && !(k.slice(0, -1) in v)).map((k) => `${ou}.${k} manque`),
    ...Object.entries(v).flatMap(([k, x]) => (champs.has(k) ? ecarts(x, o[champs.get(k)!], `${ou}.${k}`) : [`${ou}.${k} inconnu`])),
  ];
}
/** Les champs d'un schéma ou d'une valeur, à plat : « client.nom ». */
const feuilles = (o: Json, schema: boolean, ou = ""): string[] =>
  Object.entries(o).flatMap(([k, v]) => {
    const nom = ou + k.replace(/\*$/, "");
    return v && typeof v === "object" && !Array.isArray(v) && !(schema && "liste" in v) ? feuilles(v, schema, `${nom}.`) : [nom];
  });

/** Une valeur pour chaque champ d'une action, d'après le schéma que le modèle voit. */
function remplir(schema: Json, n = 2): Json {
  return Object.fromEntries(
    Object.entries(schema.properties as Json).map(([k, s]) => {
      if (s.enum) return [k, s.enum[0]];
      if (s.type === "array") return [k, [s.items?.enum?.[0] ?? (k === "effacer" ? "budget_max" : "valeur-1")]];
      return [k, s.type === "number" || s.type === "integer" ? n : s.type === "boolean" ? false : "valeur-1"];
    }),
  );
}
/** Le nom d'un groupe et son identifiant ne vont pas ensemble. */
const sansNomDeGroupe = ({ groupe_nom: _g, ...a }: Json): Json => a;
const offertes = async () => new Map((await worker().outils({ application: "agence" })).outils.map((o) => [o.nom, o]));

beforeEach(async () => {
  await viderJournaux();
  await regler({ defaut: true });
});
afterEach(async () => {
  vi.unstubAllGlobals();
  await regler({ defaut: true });
});

describe("les actions du système de l'agence dans le sas", () => {
  it("trente-trois actions, le nombre que dit docs/clone-agent/27-applications-a-cle.md ; la fiche ne nomme que les leurs, et leurs champs", () => {
    expect(actions).toHaveLength(33);
    const champs = new Map(actions.map((a) => [a.name, Object.keys(a.props)]));
    const a = applicationCle("agence")!;
    for (const nom of a.actionsAuPlancher!) expect(champs.has(nom), nom).toBe(true);
    for (const [nom, p] of Object.entries(a.provenances!)) expect(champs.get(nom), nom).toContain(p.champ);
    for (const [nom, c] of Object.entries(a.controles!))
      for (const k of [...(c.sans ?? []), ...Object.keys(c.sauf ?? {}), ...Object.entries(c.exige ?? {}).flat(2)]) expect(champs.get(nom), nom).toContain(k);
  });

  it("toutes gardées, avec tous leurs champs ; une lecture « lire », une écriture « engager », et la marque de ce qui détruit", async () => {
    const outils = [...(await offertes()).values()];
    const { gardes, ecart } = garder("k-agence", { id: "k-agence", nom: "Agence", url: "cle:agence", cle: true, sujet: applicationCle("agence")!.sujet }, { outils });
    expect(ecart).toBe(0);
    expect(gardes.map((o) => o.nom).sort()).toEqual(actions.map((a) => a.name).sort());
    for (const a of actions) {
      const o = gardes.find((x) => x.nom === a.name)!;
      const p = (o.schema as Json).properties as Json;
      expect(Object.keys(p).sort(), a.name).toEqual(Object.keys(a.props).sort());
      expect((o.schema as Json).required ?? [], a.name).toEqual(Object.keys(a.props).filter((k) => a.props[k].required));
      expect(JSON.stringify(o.schema).length, a.name).toBeLessThanOrEqual(4_000);
      expect(a.description.length, a.name).toBeLessThanOrEqual(300);
      for (const [k, d] of Object.entries(a.props)) {
        expect((d.description ?? "").length, `${a.name}.${k}`).toBeLessThanOrEqual(100);
        expect(p[k].description ?? "", `${a.name}.${k}`).toContain(d.description ?? "");
        expect((p[k].enum ?? p[k].items?.enum)?.length, `${a.name}.${k}`).toBe(d.options?.options.length);
      }
    }
    expect(gardes.filter((o) => o.genre === "lire").map((o) => o.nom).sort()).toEqual(LECTURES);
    expect(new Set(gardes.filter((o) => o.genre !== "lire").map((o) => o.genre))).toEqual(new Set(["engager"]));
    expect(outils.filter((o) => o.annotations?.destructiveHint).map((o) => o.nom).sort()).toEqual(DETRUISENT);
  });

  it("aucune valeur par défaut ni champ facultatif pour masquer, archiver, supprimer et la provenance d'une note", async () => {
    const o = await offertes();
    for (const [a, k] of [["masquer_annonce", "masquer"], ["archiver_annonce", "archiver"], ["supprimer_annonce", "supprimer"], ["ajouter_note", "venu_de"], ["completer_note", "venu_de"]]) {
      expect((o.get(a)!.schema as Json).required, a).toContain(k);
      expect((o.get(a)!.schema as Json).properties[k], a).not.toHaveProperty("default");
    }
  });
});

describe("le dépôt d'une photo", () => {
  const photo = (n: number) => new Uint8Array(n).fill(7);
  const deposer = (d: Json = {}) => worker().deposer({ application: "agence", action: "ajouter_photos", cle: CLE, type: "image/jpeg", octets: photo(100), ...d });
  const fichiers = async () => ((await journal()) as (Json & { chemin: string })[]).filter((x) => x.chemin === "/v1/courtier/fichiers");

  it("les octets seuls, avec leur longueur et leur type, à l'hôte de la clé ; l'identifiant du service revient", async () => {
    expect(await deposer()).toEqual({ fichier: expect.stringMatching(/^f[0-9a-f]{16}$/) });
    expect(await fichiers()).toEqual([expect.objectContaining({ methode: "POST", hote: "courtiers.agence-essai.ch", type: "image/jpeg", taille: 100 })]);
    expect((await fichiers())[0]).not.toHaveProperty("accord");
  });

  it("seulement l'application et l'action qui le déclarent, un JPEG ou un PNG, 15 000 000 octets au plus : dans le Worker, et dans le relais", async () => {
    const PIPEDRIVE = { secret_text: "a1b2c3d4e5f6a7b8c9d0a1b2c3d4e5f6a7b8c9d0" };
    const refuses: Json[] = [
      { action: "retirer_photos" }, { action: "lister_medias" }, { action: "toString" }, { action: "" }, { type: "image/svg+xml" }, { type: "image/jpeg\r\nx: 1" }, { octets: photo(0) }, { octets: photo(15_000_001) },
      { octets: "texte" }, { cle: { ...CLE, adresse: "https://127.0.0.1/v1" } }, { application: "pipedrive", action: "add_note", cle: PIPEDRIVE }, { application: "inconnue" },
    ];
    const relais = (env as unknown as { RELAIS: RelaisRpc }).RELAIS;
    for (const d of refuses) {
      const quoi = JSON.stringify({ ...d, octets: undefined });
      expect(await erreurDe(deposer(d)), `Worker ${quoi}`).not.toBe("");
      expect(await erreurDe(relais.deposerFichier({ application: "agence", action: "ajouter_photos", cle: CLE, type: "image/jpeg", octets: photo(100), ...d } as never)), `relais ${quoi}`).not.toBe("");
    }
    expect(await fichiers()).toEqual([]);
    expect(await relais.deposerFichier({ application: "agence", action: "ajouter_photos", cle: CLE, type: "image/png", octets: photo(15_000_000) })).toEqual({ fichier: expect.stringMatching(/^f/) });
    expect((await fichiers()).map((x) => x.taille)).toEqual([15_000_000]);
  });

  const LOURDE = 15_000_000;
  const issues = (l: PromiseSettledResult<unknown>[]) => l.map((x) => (x.status === "fulfilled" ? "ok" : (x.reason as Error).message)).sort();
  const INJOIGNABLE = "application : injoignable";

  it("trois fichiers lourds à la fois dans le Worker ; au-delà, injoignable et rien ne part ; la place revient, même après un refus ou une panne", async () => {
    const lents = () => regler({ agSuite: Array.from({ length: 5 }, () => ({ geste: "fichiers", rend: "lent" })) });
    const cinq = () => Promise.allSettled(Array.from({ length: 5 }, () => deposer({ octets: photo(LOURDE) })));
    await lents();
    expect(issues(await cinq())).toEqual([INJOIGNABLE, INJOIGNABLE, "ok", "ok", "ok"]);
    expect(await fichiers()).toHaveLength(3);
    await regler({ agSuite: [415, 503, 415, 503, 404].map((rend) => ({ geste: "fichiers", rend })) });
    for (let i = 0; i < 5; i++) await erreurDe(deposer({ octets: photo(LOURDE) }));
    await lents();
    expect(issues(await cinq())).toEqual([INJOIGNABLE, INJOIGNABLE, "ok", "ok", "ok"]);
  });

  it("de même dans le relais", async () => {
    let enRoute: ((issue: IssueDepot | Error) => void)[] = [];
    const lie = { [liaisonApplications(applicationCle("agence")!.famille)]: { deposer: () => new Promise((fin, rate) => enRoute.push((x) => (x instanceof Error ? rate(x) : fin(x)))) } } as never;
    const un = () => deposerFichier(lie, { application: "agence", action: "ajouter_photos", cle: CLE, type: "image/jpeg", octets: photo(LOURDE) });
    for (const issue of [{ fichier: `f${"0".repeat(16)}` }, { refus: "type" }, new Error(INJOIGNABLE), new Error("une panne")] as (IssueDepot | Error)[]) {
      enRoute = [];
      const l = [un(), un(), un()];
      const fin = Promise.allSettled(l);
      expect(enRoute).toHaveLength(3);
      await expect(un()).rejects.toThrow(INJOIGNABLE);
      expect(enRoute).toHaveLength(3);
      for (const f of enRoute) f(issue);
      await fin;
    }
  });

  it("chaque refus du service est le sien ; occupé, fermé ou muet : injoignable ; la clé refusée : connexion à refaire", async () => {
    for (const [statut, refus] of [[400, "illisible"], [413, "poids"], [415, "type"]] as const) {
      await regler({ agSuite: [{ geste: "fichiers", rend: statut }] });
      expect(await deposer(), String(statut)).toEqual({ refus });
    }
    for (const rend of [429, 500, 503, "perdu"]) {
      await regler({ agSuite: [{ geste: "fichiers", rend }] });
      expect(await erreurDe(deposer()), String(rend)).toBe("application : injoignable");
    }
    await regler({ agSuite: [{ geste: "fichiers", rend: 404 }] });
    expect(await erreurDe(deposer())).toBe("application : accès refusé");
    // Un 401 alors que la clé est bonne (un corps trop lent) n'est pas une clé refusée.
    await regler({ agSuite: [{ geste: "fichiers", rend: 401 }] });
    expect(await erreurDe(deposer())).toBe("application : injoignable");
    await regler({ retiree: true });
    expect(await erreurDe(deposer())).toBe("application : connexion à refaire");
  });
});

describe("le contenu de chaque geste, face au schéma du service", () => {
  it("chaque action, tous ses champs donnés puis les seuls obligatoires : un geste que le schéma accepte ; ensemble, tous ses champs", async () => {
    const couverts = new Map<string, Set<string>>();
    for (const [nom, o] of await offertes()) {
      const geste = GESTE[nom] ?? nom;
      const schema = o.schema as Json;
      const tous = remplir(schema);
      if (nom === "modifier_client") tous.effacer = schema.properties.effacer.items.enum;
      if (nom === "modifier_annonce") tous.effacer = schema.properties.effacer.items.enum;
      const requis = Object.fromEntries(Object.entries(tous).filter(([k]) => (schema.required ?? []).includes(k)));
      for (const args of [sansNomDeGroupe(tous), requis]) {
        await viderJournaux();
        const r = await faire(nom, args, ecrit(nom) ? OUI : undefined);
        expect(r.erreur, `${nom} ${r.texte}`).toBe(false);
        const [x, ...reste] = await recues();
        expect(reste, nom).toEqual([]);
        expect(x, nom).toMatchObject({ chemin: "/v1/courtier", geste });
        expect(x.accord, nom).toBe(ecrit(nom) ? OUI : undefined);
        expect(ecarts(x.args, CONTRAT[geste], nom)).toEqual([]);
        // Rien de ce qui est donné ne se perd : autant de champs reçus que de champs donnés.
        expect(feuilles(x.args, false).length, nom).toBe(Object.keys(args).length);
        for (const f of feuilles(x.args, false)) couverts.set(geste, (couverts.get(geste) ?? new Set()).add(f));
        await regler({ defaut: true });
      }
    }
    const absents = Object.keys(CONTRAT).flatMap((g) => feuilles(CONTRAT[g], true).filter((f) => !couverts.get(g)?.has(f)).map((f) => `${g}.${f}`));
    // Le contrôle a trente champs au plus : sans le téléphone ni l'e-mail du propriétaire. Une vidéo se donne par son lien.
    expect(absents).toEqual(["controler_annonce.proprietaire.telephone", "controler_annonce.proprietaire.email", "ajouter_video.fichier"]);
  });

  it("les valeurs d'une liste fermée sont celles du service, une à une", async () => {
    for (const [nom, o] of await offertes()) {
      const geste = GESTE[nom] ?? nom;
      const schema = o.schema as Json;
      for (const [k, s] of Object.entries(schema.properties as Json)) {
        const valeurs = (s.enum ?? s.items?.enum) as string[] | undefined;
        if (!valeurs || (nom === "modifier_client" && k === "effacer")) continue;
        await viderJournaux();
        await regler({ defaut: true });
        const args = Object.fromEntries(Object.entries(remplir(schema)).filter(([x]) => (schema.required ?? []).includes(x)));
        await faire(nom, { ...args, [k]: s.enum ? valeurs[0] : valeurs }, ecrit(nom) ? OUI : undefined);
        const [x] = await recues();
        const chemin = feuilles(x.args, false).find((f) => JSON.stringify(f.split(".").reduce((v: any, p) => v[p], x.args)) === JSON.stringify(s.enum ? valeurs[0] : x.args[k.split("_")[0]] ?? valeurs)) ?? k;
        const attendu = [chemin, k, `criteres.${k}`, `suivi.${k}`].map((f) => lire(CONTRAT[geste], f)).find((v) => v !== undefined) as any;
        expect((Array.isArray(attendu) ? attendu : attendu?.liste).map((v: string) => (k === "effacer" ? v.replace(".", "_") : v)), `${nom}.${k}`).toEqual(valeurs);
      }
    }
  });

  it("les objets recomposés ; false, 0 et une liste vide partent, un champ non donné ne part pas", async () => {
    await faire("creer_recherche", { client_nom: "Lovelace", client_direct: false, communes: [], budget_min: 0, renovation: false, statut: "active" }, OUI);
    await faire("modifier_client", { recherche_id: "r0a1b2c3d4e", client_telephone: "+41 21 000 00 00", effacer: ["client_email", "relance"] }, OUI + "2");
    await faire("modifier_annonce", { reference_bien: "LUT-1", version: 3, prix_affiche: false, atouts: [], en_titre: "Lake house", effacer: ["fr_titre", "prix"] }, OUI + "3");
    await faire("masquer_annonce", { reference_bien: "LUT-1", masquer: false, version: 3 }, OUI + "4");
    await faire("ranger_note", { note_id: "n0a1b2c3d4e5f", groupe_nom: "Visites" }, OUI + "5");
    expect((await recues()).map((x) => x.args)).toEqual([
      { client: { nom: "Lovelace", direct: false }, criteres: { communes: [], budget_min: 0, renovation: false }, suivi: { statut: "active" } },
      { recherche: "r0a1b2c3d4e", client: { telephone: "+41 21 000 00 00" }, effacer: ["email", "relance"] },
      { reference_bien: "LUT-1", version: 3, prix_affiche: false, atouts: [], en: { titre: "Lake house" }, effacer: ["fr.titre", "prix"] },
      { reference_bien: "LUT-1", masquer: false, version: 3 },
      { note: "n0a1b2c3d4e5f", groupe: "Visites" },
    ]);
  });

  it("un booléen obligatoire absent ou en texte, un groupe donné deux fois : rien ne part", async () => {
    for (const [a, args] of [
      ["masquer_annonce", { reference_bien: "LUT-1", version: 3 }],
      ["masquer_annonce", { reference_bien: "LUT-1", masquer: null }],
      ["supprimer_annonce", { reference_bien: "LUT-1" }],
      ["ranger_note", { note_id: "n0a1b2c3d4e5f", groupe_id: "g0a1b2c3d4e5f", groupe_nom: "Visites" }],
    ] as const) {
      const r = await faire(a, args, OUI).catch((x: Error) => ({ erreur: true, texte: x.message }));
      expect(r.erreur, JSON.stringify(args)).toBe(true);
      expect(r.texte).not.toContain("incertain");
    }
    expect(await recues()).toEqual([]);
  });
});

/** La forme d'un champ dans le schéma du service, d'après son chemin. */
function lire(f: unknown, chemin: string): unknown {
  let o: any = f;
  for (const p of chemin.split(".")) o = o?.[p] ?? o?.[`${p}*`];
  return o;
}

describe("l'identifiant du « oui »", () => {
  it("une écriture sans lui, ou avec une autre forme, n'atteint pas le réseau ; une lecture qui en porte un non plus", async () => {
    for (const a of actions.filter((x) => ecrit(x.name))) expect(await erreurDe(faire(a.name, {})), a.name).toContain("demande invalide");
    for (const oui of ["court", "a".repeat(81), "identifiant du oui essai", "identifiant-du-oui\r\nx: 1"]) expect(await erreurDe(faire("retirer_note", { note_id: "n0a1b2c3d4e5f" }, oui)), oui).toContain("demande invalide");
    expect(await erreurDe(faire("lister_notes", {}, OUI))).toContain("demande invalide");
    expect(await recues()).toEqual([]);
  });

  it("une autre application n'en reçoit jamais : la demande est refusée", async () => {
    const cle = { site_url: "https://atelier-rive.ghost.io", admin_key_id: "6762f0a1b2c3d4e5f6a7b8c9", admin_key_secret: "ab".repeat(32) };
    expect(await erreurDe(worker().executer({ application: "ghost", action: "ghost_create_post", cle, arguments: { title: "x" }, oui: OUI }))).toContain("demande invalide");
  });

  it("glissé dans les arguments, il est sans effet", async () => {
    expect(await erreurDe(faire("retirer_note", { note_id: "n0a1b2c3d4e5f", oui: OUI, "megga-accord": OUI }))).toContain("demande invalide");
    await faire("retirer_note", { note_id: "n0a1b2c3d4e5f", oui: "autre-identifiant-glisse", accord: "autre-identifiant-glisse" }, OUI);
    expect(await recues()).toEqual([{ chemin: "/v1/courtier", geste: "retirer_note", args: { note: "n0a1b2c3d4e5f" }, accord: OUI }]);
  });
});

describe("les réponses", () => {
  const perdue = async (geste: string, ...rend: unknown[]) => regler({ agSuite: rend.map((x) => ({ geste, rend: x })) });
  const retirer = () => faire("retirer_note", { note_id: "n0a1b2c3d4e5f" }, OUI);

  it("« trouve: false » est une lecture réussie ; les identifiants et les noms à la forme que lit la carte", async () => {
    await regler({ agRendus: { lire_recherche: { trouve: false, motif: "introuvable" } } });
    expect(await faire("lire_recherche", { recherche_id: "r0a1b2c3d4e" })).toMatchObject({ erreur: false, texte: JSON.stringify({ trouve: false, motif: "introuvable" }) });
    const l = JSON.parse((await faire("lister_recherches")).texte);
    expect(l.recherches[0]).toMatchObject({ recherche_id: "r0a1b2c3d4e", nom: "Ada Lovelace" });
    const n = JSON.parse((await faire("lister_notes")).texte);
    expect(n.notes[0]).toMatchObject({ note_id: "n0a1b2c3d4e5f", titre: "Visite de la villa, toiture à revoir", recherches: [{ recherche_id: "r0a1b2c3d4e", nom: "Ada Lovelace" }], groupe: { groupe_id: "g0a1b2c3d4e5f", nom: "Visites" } });
    expect(JSON.parse((await faire("lire_note", { note_id: "n0a1b2c3d4e5f" })).texte)).toMatchObject({ note_id: "n0a1b2c3d4e5f", titre: "Visite de la villa, toiture à revoir" });
    expect(JSON.parse((await faire("lire_note", { note_id: "n0a1b2c3d4e5f", signe: 9_000 })).texte)).not.toHaveProperty("titre");
  });

  it("« fait: false » : un échec certain, avec son motif, sans seconde demande", async () => {
    await regler({ agRendus: { retirer_note: { fait: false, motif: "introuvable" } } });
    const r = await retirer();
    expect(r.erreur).toBe(true);
    expect(r.texte).toContain("introuvable");
    expect(await recues()).toHaveLength(1);
  });

  it("une réponse perdue, un 500 ou « isError » : redemandé une fois, à l'identique ; la première réponse revient", async () => {
    for (const rend of ["perdu", 500, 504, "erreur"]) {
      await viderJournaux();
      await regler({ defaut: true });
      await perdue("retirer_note", rend);
      const r = await retirer();
      expect(r.erreur, `${rend} ${r.texte}`).toBe(false);
      expect(JSON.parse(r.texte), String(rend)).toEqual(rend === "perdu" ? { fait: true, deja: true } : { fait: true });
      const l = await recues();
      expect(l, String(rend)).toHaveLength(2);
      expect(l[1]).toEqual(l[0]);
    }
  });

  it("une connexion coupée, puis une réponse : redemandé une fois ; coupée deux fois : l'erreur d'un 504", async () => {
    const a = actions.find((x) => x.name === "retirer_note")!;
    const ctx = { auth: { props: CLE }, propsValue: { note_id: "n0a1b2c3d4e5f" }, oui: OUI };
    const sortie = vi.fn(async () => Response.json({ jsonrpc: "2.0", id: 1, result: { content: [], structuredContent: { fait: true } } }));
    sortie.mockRejectedValueOnce(new TypeError("Network connection lost."));
    vi.stubGlobal("fetch", sortie);
    expect(await a.run(ctx)).toEqual({ fait: true });
    expect(sortie).toHaveBeenCalledTimes(2);
    sortie.mockRejectedValue(new TypeError("Network connection lost."));
    await expect(a.run(ctx)).rejects.toMatchObject({ status: 504 });
    expect(sortie).toHaveBeenCalledTimes(4);
  });

  it("rien ne revient deux fois, ou un refus après une réponse perdue : incertain, jamais une troisième demande", async () => {
    for (const second of ["perdu", "erreur", 503, 401, 403]) {
      await viderJournaux();
      await regler({ defaut: true });
      await perdue("retirer_note", "perdu", second);
      expect(await erreurDe(retirer()), String(second)).toMatch(/^incertain/);
      expect(await recues(), String(second)).toHaveLength(2);
    }
  });

  it("503 et des arguments refusés : des échecs certains, une seule demande ; 403 : accès refusé", async () => {
    for (const rend of [503, "arguments"]) {
      await viderJournaux();
      await regler({ defaut: true });
      await perdue("retirer_note", rend);
      expect(await retirer(), String(rend)).toMatchObject({ erreur: true });
      expect(await recues(), String(rend)).toHaveLength(1);
    }
    await perdue("retirer_note", 403);
    expect(await erreurDe(retirer())).toContain("accès refusé");
  });

  it("un 401 : la clé à rebrancher si le service la refuse ; la clé acceptée, un échec certain de cette demande", async () => {
    await perdue("retirer_note", 401);
    expect(await retirer()).toMatchObject({ erreur: true });
    await regler({ retiree: true });
    expect(await erreurDe(retirer())).toContain("connexion à refaire");
  });

  it("un 401 qui ne vient pas de la clé, sa relecture sans réponse : une erreur ordinaire, ni à rebrancher, ni incertaine, en lecture comme en écriture", async () => {
    const a = applicationCle("agence")!;
    const cas: [string, Json, string | undefined][] = [["lister_notes", {}, undefined], ["retirer_note", { note_id: "n0a1b2c3d4e5f" }, OUI]];
    for (const [nom, args, oui] of cas)
      for (const relecture of ["coupée", 503, 401] as const) {
        const natif = vi.fn(async (_url: RequestInfo | URL, init?: RequestInit) => {
          if (JSON.parse(String(init?.body)).method === "tools/call") return Response.json({}, { status: 401 });
          if (relecture === "coupée") throw new TypeError("Network connection lost.");
          return Response.json({}, { status: relecture });
        });
        const s = sortieFiltree(natif as typeof fetch);
        vi.stubGlobal("fetch", s.fetch);
        const v: Appel = { panne: false, hotes: new Set(["courtiers.agence-essai.ch"]), fin: new AbortController().signal };
        const r = s.appel.run(v, () => executer(agence, a, nom, CLE, args, v, oui));
        const quoi = `${nom}, ${relecture}`;
        // Le service refuse la clé elle-même : à rebrancher, comme avant.
        if (relecture === 401) expect(await erreurDe(r), quoi).toContain("connexion à refaire");
        else expect(await r.catch((x: Error) => x.message), quoi).toEqual({ erreur: true, texte: expect.stringContaining("Nothing was done") });
        expect(natif, quoi).toHaveBeenCalledTimes(2);
      }
  });

  it("une lecture sans réponse : une erreur ordinaire, demandée une fois", async () => {
    for (const rend of [503, "erreur"]) {
      await viderJournaux();
      await regler({ defaut: true });
      await perdue("lister_notes", rend);
      expect(await faire("lister_notes"), String(rend)).toMatchObject({ erreur: true });
      expect(await recues(), String(rend)).toHaveLength(1);
    }
  });

  it("la vérification de la clé : acceptée, refusée (401), injoignable pour tout le reste", async () => {
    const verifier = (cle = CLE) => worker().verifier({ application: "agence", cle });
    expect(await verifier()).toMatchObject({ valide: true });
    expect(await verifier({ ...CLE, cle: "une-autre-cle-d-essai-0123456789-abcdef" })).toMatchObject({ valide: false });
    expect(await erreurDe(verifier({ ...CLE, adresse: "https://courtiers.agence-essai.ch" }))).toContain("injoignable");
    await regler({ panne: true });
    expect(await erreurDe(verifier())).toContain("injoignable");
  });
});
