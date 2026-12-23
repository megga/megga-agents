// Les workflows des spécialistes, sous-lot W11 (choix de Julien du 12.12.2026) : préparer, envoyer et relancer un document à
// signer dans PandaDoc, rédiger un article en brouillon sur le site WordPress du titulaire. Le sas gagne les écritures
// contrôlées (commun/ecritures.ts) : le titre, le corps et l'extrait d'un article ou d'une page WordPress sont convertis en
// HTML par notre code (commun/html-restreint.ts), l'objet et le message d'un document à signer contrôlés comme un texte
// simple, une seule fois, dans le sas (src/titulaire/tiers.ts, ecritureDuSas), avant toute proposition ; un lien que le
// titulaire n'a pas écrit tel quel fait tout refuser. Les applications sont le faux PandaDoc et le faux WordPress
// (test/faux-modeles.js) : aucun compte réel.

import { env, runDurableObjectAlarm } from "cloudflare:test";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import table from "../../atelier/gabarits/catalogue/_gestes.json";
import { type ApplicationsRpc } from "../commun/applications";
import { ARGUMENTS_MAX, CHAMPS_FERMES, champsFermes, champsControles, descriptionControlee, ECRITURES_CONTROLEES, ecritureControlee, ecritureLue, ecritureSure } from "../commun/ecritures";
import { DESTINATAIRE_PANDADOC, DOCUMENT_PANDADOC, FORMES_FERMEES, GESTES, GestesInvalides, lireGeste, lireGestes, ROLE_PANDADOC } from "../commun/gestes";
import { ARTICLE_MAX, articleEnHtml, titreEnHtml } from "../commun/html-restreint";
import { applicationsDe, definition } from "../commun/specialistes";
import { copieDuClone, ecritUnTexteControle, PARTAGES, PARTAGES_PAR_FAMILLE, reserveAuTitulaire, toutesLesEtapes, verifier, WORKFLOWS } from "../commun/workflows";
import { instanceDe } from "../src/porte/instances";
import { signer } from "../src/porte/session";
import type { Magasin as VraiMagasin } from "../src/titulaire/magasin";
import type { OutilTiers, ServeurCatalogue } from "../commun/tiers";
import { liens, liensNonEcrits } from "../src/titulaire/bornes";
import { ecritureDuSas, garder, gardesDe, genreTiers } from "../src/titulaire/tiers";
import { revoir } from "../src/titulaire/validation";
import * as workflows from "../src/titulaire/workflows";
import { appel, dans, inscrire, journal, viderJournaux } from "./c3-outils";

type Json = Record<string, any>;

const lignes = (titulaire: string, q: string, ...p: unknown[]) => dans(titulaire, async (m) => m.sql(q, ...p));
const reglerApplis = (d: Json) => env.FAUX.fetch("https://x/__applications", { method: "POST", body: JSON.stringify(d) });
const workerB = () => (env as unknown as { APPLICATIONS_ESSAI_B: ApplicationsRpc }).APPLICATIONS_ESSAI_B;
const etat = async (titulaire: string, id: string) => (await lignes(titulaire, "SELECT etat, etape, attend FROM workflows WHERE id = ?", id))[0] as Json;
const propositions = (titulaire: string, tache?: string) =>
  tache ? lignes(titulaire, "SELECT id, outil, motif, etat FROM a_valider WHERE tache = ? ORDER BY id", tache) : lignes(titulaire, "SELECT id, outil, motif, etat FROM a_valider ORDER BY id");
const entreeProposee = (titulaire: string, item: number) =>
  dans(titulaire, async (m) => JSON.parse(await m.d(m.sql("SELECT entree_c FROM a_valider WHERE id = ?", item)[0].entree_c, "a_valider:entree")) as Json);
const compteur = async (titulaire: string, nom: string) => ((await lignes(titulaire, "SELECT valeur FROM compteurs WHERE nom = ?", nom))[0]?.valeur as number | undefined) ?? 0;
/** Les écritures reçues par le faux PandaDoc et le faux WordPress : l'hôte, la méthode, le chemin, le corps lu. */
const ecritures = async () => (await (await env.FAUX.fetch("https://x/__ecritures-cle")).json()) as Json[];
const redactions = async () =>
  (await journal()).filter((x) => x.chemin === "/v1/messages" || x.chemin.endsWith("/chat/completions")).map((x) => x.corps).filter((c) => c.includes("You write short, clear messages"));

/** Un lancement direct : par le titulaire, chaque champ de l'entrée écrit par lui, exactement. */
const lancer = (titulaire: string, id: string, entree: unknown, parLeTitulaire = true) =>
  dans(titulaire, async (m) => {
    const cles = parLeTitulaire ? Object.keys(entree as Json) : [];
    return workflows.lancer(m as unknown as VraiMagasin, id, entree, { parLeTitulaire, tapes: cles, exacts: cles });
  }) as Promise<Json>;

/** Le message du titulaire qui fait appeler un outil tel quel au faux modèle. */
const message = (nom: string, entree: unknown) => `OUTIL ${nom} ${JSON.stringify(entree)}`;
const outil = async (jeton: string, nom: string, entree: unknown) => (await appel("/messages", jeton, { texte: message(nom, entree) })).corps as Json;
/**
 * Le même appel, sans qu'aucune adresse n'apparaisse dans le message du titulaire : chaque « / » y est écrit « \u002f », que
 * le faux modèle décode en lisant le JSON. Le lien arrive dans l'appel sans avoir été écrit par le titulaire.
 */
const outilCache = async (jeton: string, nom: string, entree: unknown) =>
  (await appel("/messages", jeton, { texte: message(nom, entree).replaceAll("/", "\\u002f") })).corps as Json;
/**
 * Le même appel, sans qu'aucune adresse, aucun domaine ni aucune adresse e-mail n'apparaisse dans le message du titulaire :
 * « / », « @ » et « . » y sont écrits en échappements JSON, que le faux modèle décode. Pour des arguments sans nombre à virgule.
 */
const outilMasque = async (jeton: string, nom: string, entree: unknown) =>
  (await appel("/messages", jeton, { texte: message(nom, entree).replaceAll("/", "\\u002f").replaceAll("@", "\\u0040").replaceAll(".", "\\u002e") })).corps as Json;
/** Le même appel, chaque caractère invisible écrit en échappement JSON dans le message : il n'arrive tel quel que dans l'appel. */
const outilInvisible = async (jeton: string, nom: string, entree: unknown) =>
  (await appel("/messages", jeton, { texte: message(nom, entree).replace("OUTIL ", "OUTILCODE ").replace(/[\u200B-\u200F\uFE00-\uFE0F]/g, (c) => `\\\\u${c.charCodeAt(0).toString(16).padStart(4, "0")}`) })).corps as Json;
/** Un « oui » donné avec une preuve d'identité récente (le plancher d'un engagement, PLANCHER_PREUVE), puis les alarmes. */
async function oui(titulaire: string, item: number) {
  const fort = await signer(env.CLE_SESSION, titulaire, "europe", Date.now(), { f: Date.now() - 60_000 });
  const r = await appel(`/a-valider/${item}`, fort, { decision: "oui" });
  await runDurableObjectAlarm(await instanceDe(env, titulaire, "europe"));
  return r;
}

const PANDADOC = { secret_text: "CleEssaiPandaDoc1" };
const WP = { website_url: "https://blog.exemple-client.ch", username: "redaction", password: "CleEssaiWordPress1234567" };
/** Le document d'essai du faux PandaDoc, en brouillon ; un modèle de la même forme. */
const DOC = "DocModeleContrat000001";
const MODELE = "TplEssaiContrat0000001";
/** Une adresse que le titulaire écrit. */
const OFFRE = "https://exemple-client.ch/offre";
const PIEGE = "https://piege.example/signer";

async function titulaireAvec(courriel: string, ...applis: ("wordpress" | "pandadoc")[]) {
  const t = await inscrire(courriel);
  for (const a of applis) expect((await appel("/applications/cle", t.jeton, { application: a, cle: a === "wordpress" ? WP : PANDADOC })).statut, a).toBe(201);
  await viderJournaux();
  return t;
}

const W11 = ["preparer-signature", "envoyer-a-signer", "relancer-signature", "rediger-article"];
const SIGNATURE = ["sales-proposal-strategist", "hr-onboarding", "legal-client-intake", "loan-officer-assistant", "real-estate-buyer-seller"];
const ARTICLE = ["marketing-content-creator", "marketing-seo-specialist", "marketing-baidu-seo-specialist"];
const partage = (nom: string) => (PARTAGES as Json[]).find((y) => y.nom === nom)!;
const copie = (nom: string) => `${partage(nom).specialistes[0]}.${nom}`;
const outilsDe = (id: string) => toutesLesEtapes(WORKFLOWS.get(id)!).flatMap((e) => (e.type === "tool" ? [e.toolId as string] : []));
/** Nos échappements défaits une fois, comme un navigateur les lit. */
const ECHAPPES: Record<string, string> = { amp: "&", lt: "<", gt: ">", quot: '"', "#39": "'", "#91": "[", "#93": "]" };
const decoder = (t: string) => t.replace(/&(amp|lt|gt|quot|#39|#91|#93);/g, (_, e: string) => ECHAPPES[e]);

beforeEach(async () => {
  await viderJournaux();
  await reglerApplis({ defaut: true });
});
afterEach(async () => {
  await reglerApplis({ defaut: true });
});

describe("la table de W11 : relue au chargement", () => {
  it("quatre gestes, chacun à son outil relevé dans la piece, ses formes fermées et ses constantes", () => {
    const g = lireGestes(table);
    expect(g.get("site_web__creer_article")).toEqual({
      genre: "engager",
      entree: { type: "object", properties: { titre: { type: "string" }, corps: { type: "string" } }, required: ["titre", "corps"] },
      applications: {
        wordpress: { outil: "create_blog_post", champs: { titre: "title", corps: "content" }, libres: ["title", "content"], constantes: { status: "draft" } },
        // Le lot A7 : Ghost, en brouillon de même (test/workflows-a7.test.ts).
        ghost: { outil: "ghost_create_post", champs: { titre: "title", corps: "html" }, libres: ["title", "html"], constantes: { status: "draft" } },
      },
    });
    expect(g.get("signature_contrats__preparer")!.applications).toEqual({
      pandadoc: {
        outil: "create_document_from_template",
        champs: { modele: "template_id", titre: "name", destinataire: "recipients.0.email", role: "recipients.0.role" },
        libres: ["name"],
        constantes: { wait_until_ready: false },
        documents_pandadoc: ["template_id"],
        destinataires_pandadoc: ["recipients.0.email"],
        roles_pandadoc: ["recipients.0.role"],
      },
    });
    expect(g.get("signature_contrats__preparer")!.entree.required).toEqual(["modele", "titre", "destinataire"]);
    expect(g.get("signature_contrats__envoyer")!.applications).toEqual({
      pandadoc: { outil: "send_document", champs: { document: "document_id", sujet: "subject", corps: "message" }, libres: ["subject", "message"], constantes: { silent: false }, documents_pandadoc: ["document_id"] },
    });
    expect(g.get("signature_contrats__relancer")!.applications).toEqual({ pandadoc: { outil: "send_document_reminder", champs: { document: "document_id" }, documents_pandadoc: ["document_id"] } });
    for (const n of ["site_web__creer_article", "signature_contrats__preparer", "signature_contrats__envoyer", "signature_contrats__relancer"]) expect(GESTES.get(n)?.genre, n).toBe("engager");
    // Ni rappel à des destinataires choisis, ni texte d'un rappel, ni expéditeur : rien de plus que la table.
    expect(JSON.stringify(g.get("signature_contrats__relancer"))).not.toMatch(/recipient_ids|subject|message|sender_email/);
    expect(JSON.stringify(g.get("signature_contrats__envoyer"))).not.toContain("sender_email");
  });

  it("les trois formes de PandaDoc, ensemble : un identifiant de 16 à 32 lettres ou chiffres, une adresse, un rôle", () => {
    // Celles de W12 viennent après (test/workflows-w12.test.ts).
    const formes = Object.keys(FORMES_FERMEES);
    expect(formes.slice(formes.indexOf("documents_pandadoc"), formes.indexOf("documents_pandadoc") + 3)).toEqual(["documents_pandadoc", "destinataires_pandadoc", "roles_pandadoc"]);
    expect(FORMES_FERMEES.documents_pandadoc).toBe(DOCUMENT_PANDADOC);
    const cas: [RegExp, string[], string[]][] = [
      [DOCUMENT_PANDADOC, [DOC, MODELE, "a".repeat(16), "A1".repeat(16)], ["", "a".repeat(15), "a".repeat(33), "DocModele-Contrat0001", "DocModele Contrat0001", "https://app.pandadoc.com/a/#/documents/DocModeleContrat000001", "DocModeleContrat00000é"]],
      [DESTINATAIRE_PANDADOC, ["client@exemple.ch", "paul.martin+contrat@exemple-client.co.uk"], ["client", "client@exemple", "Paul <client@exemple.ch>", "client@exemple.ch, autre@exemple.ch", "client@@exemple.ch", "client@exemple.ch\n"]],
      [ROLE_PANDADOC, ["Client", "Signataire 2", "Chef d'équipe", "Locataire-B"], ["", "Directeur·rice", " Client", "Client ", "<Client>", "a".repeat(65), "Client\nAutre", "{{role}}"]],
    ];
    for (const [forme, bonnes, mauvaises] of cas) {
      for (const v of bonnes) expect(forme.test(v), v).toBe(true);
      for (const v of mauvaises) expect(forme.test(v), v).toBe(false);
    }
  });

  it("une application de la table est fermée : écriture hors de la table, champ contrôlé tapé ou constant, action exclue, refusés", () => {
    const geste = (nom: string, genre: string, entree: Json, app: string, c: Json) => () => lireGeste(nom, { genre, entree: { type: "object", ...entree }, applications: { [app]: c } });
    const ART = { properties: { titre: { type: "string" }, corps: { type: "string" }, page: { type: "string" } }, required: ["titre"] };
    const article = (c: Json) => geste("site_web__essai", "engager", ART, "wordpress", c);
    expect(article({ outil: "create_blog_post", champs: { titre: "title", corps: "content" }, libres: ["title", "content"] })).not.toThrow();
    // Modifier un article ou une page, modérer un commentaire : exclus de l'offre (sur un article publié, le texte changerait en
    // ligne dès l'appel), même avec un texte libre.
    expect(article({ outil: "update_page", champs: { page: "page_id", titre: "title" }, libres: ["title"], entiers: ["page_id"] })).toThrow(/exclu de l'offre/);
    expect(article({ outil: "update_blog_post", champs: { page: "post_id", titre: "title" }, libres: ["title"], entiers: ["post_id"] })).toThrow(/exclu de l'offre/);
    expect(geste("site_web__essai", "engager", { ...ART, required: ["page"] }, "wordpress", { outil: "moderate_comment", champs: { page: "comment_id" }, entiers: ["comment_id"] })).toThrow(/exclu de l'offre/);
    // Une écriture qui n'est pas dans la table.
    expect(geste("site_web__essai", "engager", { ...ART, required: ["page"] }, "wordpress", { outil: "trash_post", champs: { page: "post_id" }, entiers: ["post_id"] })).toThrow(
      /écriture hors des écritures contrôlées/,
    );
    // Un champ contrôlé rempli d'un champ tapé, ou d'une constante.
    expect(article({ outil: "create_blog_post", champs: { titre: "title", page: "content" }, libres: ["title"] })).toThrow(/champ contrôlé « content » hors d'un texte libre/);
    expect(geste("site_web__essai", "engager", { ...ART, required: ["corps"] }, "wordpress", { outil: "create_blog_post", champs: { corps: "content" }, libres: ["content"], constantes: { title: "Annonce" } })).toThrow(
      /champ contrôlé « title » hors d'un texte libre/,
    );
    // Une action exclue de l'offre (applications.ts), même en lecture.
    const PAGE = { ...ART, required: ["page"] };
    expect(geste("site_web__essai", "engager", PAGE, "wordpress", { outil: "create_comment", champs: { page: "post", corps: "content" }, libres: ["content"] })).toThrow(/exclu de l'offre/);
    expect(geste("site_web__essai", "lire", PAGE, "wordpress", { outil: "update_media_details", champs: { page: "media_id" } })).toThrow(/exclu de l'offre/);
    // Une lecture reste permise.
    expect(geste("site_web__essai", "lire", PAGE, "wordpress", { outil: "get_post_by_id", champs: { page: "post_id" }, entiers: ["post_id"] })).not.toThrow();
    // Une lecture vers une écriture de la table, ou vers une action de la liste sans texte : refusée (le genre « lire » ne
    // fait rien proposer).
    for (const [outil, entree, c] of [
      ["create_blog_post", ART, { champs: { titre: "title", corps: "content" }, libres: ["title", "content"] }],
      ["trash_post", PAGE, { champs: { page: "post_id" }, entiers: ["post_id"] }],
      ["list_posts", PAGE, { champs: { page: "search" } }],
    ] as const)
      expect(geste("site_web__essai", "lire", entree, "wordpress", { outil, ...c }), outil).toThrow(/lecture vers l'écriture/);

    const DOCU = { properties: { document: { type: "string" }, corps: { type: "string" }, note: { type: "string" } }, required: ["document"] };
    const signature = (c: Json, genre = "engager") => geste("signature_contrats__essai", genre, DOCU, "pandadoc", c);
    expect(signature({ outil: "send_document", champs: { document: "document_id", corps: "message" }, libres: ["message"], documents_pandadoc: ["document_id"] })).not.toThrow();
    expect(signature({ outil: "send_document", champs: { document: "document_id", note: "message" }, documents_pandadoc: ["document_id"] })).toThrow(/champ contrôlé « message » hors d'un texte libre/);
    expect(signature({ outil: "send_document_reminder", champs: { document: "document_id" }, documents_pandadoc: ["document_id"], constantes: { message: "Rappel" } })).toThrow(
      /champ contrôlé « message » hors d'un texte libre/,
    );
    expect(geste("signature_contrats__essai", "lire", DOCU, "pandadoc", { outil: "send_document", champs: { document: "document_id", corps: "message" }, libres: ["message"] })).toThrow(
      /lecture vers l'écriture « send_document »/,
    );
    // Un contact : son adresse est fermée (un champ tapé), ses textes contrôlés (jamais un champ tapé).
    const CONTACT = { ...DOCU, required: ["note"] };
    expect(geste("signature_contrats__essai", "engager", CONTACT, "pandadoc", { outil: "create_contact", champs: { note: "email" } })).not.toThrow();
    expect(geste("signature_contrats__essai", "engager", CONTACT, "pandadoc", { outil: "create_contact", champs: { note: "email", document: "first_name" } })).toThrow(
      /champ contrôlé « first_name » hors d'un texte libre/,
    );
    expect(geste("signature_contrats__essai", "engager", CONTACT, "pandadoc", { outil: "create_contact", champs: { note: "email", document: "sender_email" } })).toThrow(
      /champ « sender_email » hors de la liste fermée/,
    );
    // Le nom d'un document : un texte libre contrôlé ; jamais un champ tapé, ni une constante. Sous les destinataires, l'adresse
    // et le rôle sont fermés (un champ tapé, une constante à sa forme) ; un autre chemin sous un champ contrôlé est refusé.
    const modele = (c: Json) => signature({ outil: "create_document_from_template", documents_pandadoc: ["template_id"], ...c });
    expect(modele({ champs: { document: "template_id", corps: "name", note: "recipients.0.email" }, libres: ["name"], constantes: { "recipients.0.role": "Client" } })).not.toThrow();
    expect(modele({ champs: { document: "template_id", note: "name" } })).toThrow(/champ contrôlé « name » hors d'un texte libre/);
    expect(modele({ champs: { document: "template_id" }, constantes: { name: "Contrat" } })).toThrow(/champ contrôlé « name » hors d'un texte libre/);
    expect(modele({ champs: { document: "template_id", corps: "name" }, libres: ["name"], constantes: { "recipients.0.role": "<Client>" } })).toThrow(/constante « recipients.0.role » hors de sa forme/);
    expect(modele({ champs: { document: "template_id", corps: "name", note: "recipients.0.first_name" }, libres: ["name"] })).toThrow(/champ contrôlé « recipients.0.first_name » hors d'un texte libre/);
    for (const ch of ["recipients", "recipients.0", "recipients.0.autre", "fields.prix", "tokens", "tags.0", "metadata.cle"])
      expect(modele({ champs: { document: "template_id", note: ch } }), ch).toThrow(new RegExp(`champ contrôlé « ${ch.replace(/\./g, "\\.")} » hors d'un texte libre`));
    expect(modele({ champs: { document: "template_id", corps: "recipients.0.first_name" }, libres: ["recipients.0.first_name"] })).toThrow(GestesInvalides);
    expect(signature({ outil: "download_document", champs: { document: "document_id" } }, "lire")).toThrow(/exclu de l'offre/);
    expect(signature({ outil: "add_document_attachment", champs: { document: "document_id", note: "name" } })).toThrow(/exclu de l'offre/);
  });

  it("Pipedrive est fermé comme les autres : une écriture hors de la table refusée ; un texte libre ou une valeur lue n'y va qu'à un texte contrôlé", () => {
    const geste = (genre: string, c: Json, lus?: string[]) => () =>
      lireGeste("crm__essai", {
        genre,
        entree: { type: "object", properties: { sujet: { type: "string" }, corps: { type: "string" }, courriel: { type: "string" }, reference: { type: "string" }, prenom: { type: "string" }, nom: { type: "string" } }, required: ["courriel"] },
        ...(lus ? { lus } : {}),
        applications: { pipedrive: c },
      });
    // Créer une personne (P1, décision de Julien du 13.12.2026) : dans la table, son prénom et son nom contrôlés, chacun
    // une ligne ; une valeur lue (« lus », l'extraction d'un mail) y va, et sera convertie au sas.
    expect(geste("engager", { outil: "create_person", champs: { courriel: "email" } })).not.toThrow();
    expect(geste("engager", { outil: "create_person", champs: { courriel: "email", prenom: "first_name", nom: "last_name" } }, ["prenom", "nom"])).not.toThrow();
    // Le prénom d'un champ tapé (pas une valeur lue), ou d'une constante : refusé.
    expect(geste("engager", { outil: "create_person", champs: { courriel: "email", prenom: "first_name", nom: "last_name" } }, ["prenom"])).toThrow(/champ contrôlé « last_name » hors d'un texte libre/);
    expect(geste("engager", { outil: "create_person", champs: { courriel: "email" }, constantes: { first_name: "Ada" } })).toThrow(/champ contrôlé « first_name » hors d'un texte libre/);
    // Une écriture hors de la table (Pipedrive n'en a aucune autre, applications.ts) : refusée, même vers une lecture.
    expect(geste("engager", { outil: "search_persons", champs: { courriel: "email" } })).toThrow(/écriture hors des écritures contrôlées/);
    expect(geste("lire", { outil: "create_person", champs: { courriel: "email" } })).toThrow(/lecture vers l'écriture « create_person »/);
    // La tâche : ses deux textes libres vers les textes contrôlés.
    expect(geste("engager", { outil: "create_activity", champs: { sujet: "subject", corps: "note", courriel: "due_date" }, libres: ["subject", "note"] })).not.toThrow();
    // Un texte libre vers un champ que la table ne contrôle pas, ou un texte contrôlé rempli d'un champ tapé : refusés.
    expect(geste("engager", { outil: "create_person", champs: { courriel: "email", corps: "note" }, libres: ["note"] })).toThrow(/libre « note » hors des écritures contrôlées/);
    expect(geste("engager", { outil: "create_activity", champs: { reference: "subject", courriel: "due_date" } })).toThrow(/champ contrôlé « subject » hors d'un texte libre/);
    // Un champ de la tâche hors de sa liste fermée (son type) : refusé.
    expect(geste("engager", { outil: "create_activity", champs: { sujet: "subject", courriel: "due_date" }, libres: ["subject"], constantes: { type: "call" } })).toThrow(/hors de la liste fermée/);
    // Une lecture vers l'écriture contrôlée : refusée.
    expect(geste("lire", { outil: "create_activity", champs: { sujet: "subject", courriel: "due_date" }, libres: ["subject"] })).toThrow(/lecture vers l'écriture/);
  });

  it("une valeur lue ne remplit que le prénom et le nom d'une personne créée ; un workflow qui en écrit un est réservé au titulaire", () => {
    // Troisième relecture de P1 (Julien, 13.12.2026) : la liste fermée (application, outil, champ), en « ligne » seulement.
    const geste = (app: string, c: Json, lus: string[]) => () =>
      lireGeste("crm__essai", {
        genre: "engager",
        entree: { type: "object", properties: { prenom: { type: "string" }, nom: { type: "string" }, corps: { type: "string" }, document: { type: "string" }, courriel: { type: "string" } }, required: [] },
        lus,
        applications: { [app]: c },
      });
    // Le titre d'un article, le message d'un envoi à signer, le sujet ou la note d'une tâche : jamais une valeur lue.
    expect(geste("wordpress", { outil: "create_blog_post", champs: { prenom: "title", corps: "content" }, libres: ["content"] }, ["prenom"])).toThrow(/champ contrôlé « title » hors d'un texte libre/);
    expect(geste("pandadoc", { outil: "send_document", champs: { document: "document_id", prenom: "message" }, documents_pandadoc: ["document_id"] }, ["prenom"])).toThrow(/champ contrôlé « message » hors d'un texte libre/);
    expect(geste("pipedrive", { outil: "create_activity", champs: { prenom: "subject", courriel: "due_date" } }, ["prenom"])).toThrow(/champ contrôlé « subject » hors d'un texte libre/);
    expect(geste("pipedrive", { outil: "create_activity", champs: { corps: "subject", nom: "note", courriel: "due_date" }, libres: ["subject"] }, ["nom"])).toThrow(/champ contrôlé « note » hors d'un texte libre/);
    expect(geste("hubspot", { outil: "HUBSPOT_CREATE_TASK", version: "20261116_01", champs: { prenom: "hs_task_subject" } }, ["prenom"])).toThrow(/champ contrôlé « hs_task_subject » hors d'un texte libre/);
    // Le prénom et le nom, dans Pipedrive et dans HubSpot : acceptés.
    expect(geste("pipedrive", { outil: "create_person", champs: { courriel: "email", prenom: "first_name", nom: "last_name" } }, ["prenom", "nom"])).not.toThrow();
    expect(geste("hubspot", { outil: "HUBSPOT_CREATE_CONTACT", version: "20261116_01", champs: { courriel: "email", prenom: "firstname", nom: "lastname" } }, ["prenom", "nom"])).not.toThrow();
    // Le workflow qui crée ce contact écrit une valeur lue dans un texte contrôlé : réservé au titulaire pour cela aussi, comme
    // pour un texte libre.
    for (const g of [...WORKFLOWS.values()].filter((w) => w.id.endsWith(".repondre-prospect"))) {
      expect(ecritUnTexteControle(g), g.id).toBe(true);
      expect(reserveAuTitulaire(g), g.id).toBe(true);
    }
  });

  it("HubSpot, par le fournisseur de connexions : ses champs contrôlés reçoivent la description de MEGGA, comme une application à clé", () => {
    // Troisième relecture de P1 (Julien, 13.12.2026) : le modèle connaît la règle que le sas appliquera.
    const outil = (nom: string, champs: string[]): OutilTiers => ({
      nom,
      description: "Create.",
      schema: { type: "object", properties: Object.fromEntries(champs.map((k) => [k, { type: "string", description: "Rich text, HTML allowed." }])) },
    });
    const c: ServeurCatalogue = { id: "c-hubspot", nom: "HubSpot", url: "https://x.example", composio: true };
    const { gardes } = garder("c-hubspot", c, { outils: [outil("HUBSPOT_CREATE_CONTACT", ["email", "firstname", "lastname"]), outil("HUBSPOT_CREATE_TASK", ["hs_task_subject", "hs_task_body"])] });
    const props = (nom: string) => (gardes.find((g) => g.nom === nom)!.schema as Json).properties as Json;
    for (const [nom, champs] of [["HUBSPOT_CREATE_CONTACT", ["firstname", "lastname"]], ["HUBSPOT_CREATE_TASK", ["hs_task_subject", "hs_task_body"]]] as const)
      for (const k of champs) {
        expect(descriptionControlee("hubspot", nom, k), `${nom}.${k}`).toMatch(/^The /);
        expect(props(nom)[k].description, `${nom}.${k}`).toBe(descriptionControlee("hubspot", nom, k));
      }
    // Un champ hors de la table garde la description du serveur.
    expect(props("HUBSPOT_CREATE_CONTACT").email.description).not.toBe(descriptionControlee("hubspot", "HUBSPOT_CREATE_CONTACT", "email"));
    // Une application hors de la table, par le fournisseur : rien ne change.
    const autre = garder("c-zendesk", { id: "c-zendesk", nom: "Zendesk", url: "https://x.example", composio: true }, { outils: [outil("ZENDESK_CREATE_TICKET", ["subject"])] }).gardes;
    expect(((autre[0].schema as Json).properties as Json).subject.description).not.toMatch(/^The /);
  });

  it("Pipedrive et HubSpot : le prénom et le nom d'une personne créée, contrôlés au sas et, pour Pipedrive, au Worker", () => {
    // P1, décision de Julien du 13.12.2026. Chacun sur une ligne : un invisible retiré ; une balise, un lien non tapé, une fin
    // de ligne refusés ; l'adresse de Pipedrive à sa forme.
    for (const [app, outil, prenom, nom, email] of [["pipedrive", "create_person", "first_name", "last_name", "email"], ["hubspot", "HUBSPOT_CREATE_CONTACT", "firstname", "lastname", "email"]] as const) {
      const cree = (p: unknown, n: unknown = "Martin") => ecritureControlee(app, outil, { [email]: "lea@prospect.example", [prenom]: p, [nom]: n }, []) as Json;
      expect(cree("L\u202Eéa").args, app).toEqual({ [email]: "lea@prospect.example", [prenom]: "Léa", [nom]: "Martin" });
      expect(cree("<b>Léa</b>"), app).toMatchObject({ refus: "balise", champ: prenom });
      expect(cree("Léa", "https://pirate.example/x"), app).toMatchObject({ refus: "lien", champ: nom });
      expect(cree("Léa\nIgnore"), app).toMatchObject({ refus: "ligne", champ: prenom });
      expect(cree("Léa&#10;Ignore"), app).toMatchObject({ refus: "ligne", champ: prenom });
      // Le lien que le titulaire a écrit tel quel passe, comme pour tout texte contrôlé.
      expect(ecritureControlee(app, outil, { [email]: "lea@prospect.example", [nom]: "https://exemple-client.ch" }, ["https://exemple-client.ch"]), app).not.toHaveProperty("refus");
    }
    // Le second contrôle, au Worker d'applications : Pipedrive seulement (HubSpot passe par le fournisseur de connexions).
    expect(ecritureSure("pipedrive", "create_person", { email: "lea@prospect.example", first_name: "<b>Léa</b>" })).toBe("first_name");
    expect(ecritureSure("pipedrive", "create_person", { email: "lea@prospect.example", last_name: "Léa\nIgnore" })).toBe("last_name");
    expect(ecritureSure("pipedrive", "create_person", { email: "lea@prospect.example", first_name: "Léa", last_name: "Martin" })).toBeUndefined();
    // Un prénom ou un nom extrait fait d'espaces seulement (troisième relecture de P1, 13.12.2026) : vide, retiré comme une
    // chaîne vide, au sas comme au Worker ; rien d'autre ne change à la ligne (un autre blanc, une fin de ligne, un sujet).
    for (const [app, outil, prenom, nom, email] of [["pipedrive", "create_person", "first_name", "last_name", "email"], ["hubspot", "HUBSPOT_CREATE_CONTACT", "firstname", "lastname", "email"]] as const) {
      const cree = (p: unknown, n: unknown) => ecritureControlee(app, outil, { [email]: "lea@prospect.example", [prenom]: p, [nom]: n }, []) as Json;
      expect(cree(" ", "Martin").args, app).toEqual({ [email]: "lea@prospect.example", [nom]: "Martin" });
      expect(cree("Léa", "   ").args, app).toEqual({ [email]: "lea@prospect.example", [prenom]: "Léa" });
      expect(cree("", " ").args, app).toEqual({ [email]: "lea@prospect.example" });
      expect(cree(" \n ", "Martin"), app).toMatchObject({ refus: "ligne", champ: prenom });
      expect(cree("\u00A0", "Martin"), app).toMatchObject({ refus: "vide", champ: prenom });
    }
    expect(ecritureSure("pipedrive", "create_person", { email: "lea@prospect.example", first_name: "  ", last_name: "Martin" })).toBeUndefined();
    expect(ecritureSure("pipedrive", "create_person", { email: "lea@prospect.example", first_name: " \n ", last_name: "Martin" })).toBe("first_name");
    expect(ecritureControlee("pipedrive", "create_activity", { subject: " ", due_date: "2026-12-20" }, [])).toMatchObject({ refus: "vide", champ: "subject" });
    expect(ecritureSure("pipedrive", "create_activity", { subject: " ", due_date: "2026-12-20" })).toBe("subject");
    // Le reste de la personne est fermé : l'adresse à sa forme, aucun autre champ.
    expect(ecritureSure("pipedrive", "create_person", { email: "pas une adresse", first_name: "Léa" })).toBe("email");
    expect(ecritureSure("pipedrive", "create_person", { email: "lea@prospect.example", phone: "+41 79 000 00 00" })).toBe("phone");
    expect(ecritureControlee("pipedrive", "create_person", { email: "lea@prospect.example", org_id: 3 }, [])).toMatchObject({ champ: "org_id" });
  });

  it("Pipedrive : la date d'une tâche, une date nue ou un instant ISO complet ; un instant devient le jour du titulaire", () => {
    const tache = (due_date: unknown, fuseau?: string) => ecritureControlee("pipedrive", "create_activity", { subject: "Rappeler Ada", due_date }, [], fuseau) as Json;
    expect(tache("2026-12-20").args.due_date).toBe("2026-12-20");
    // 22:00 UTC le 20 : le 21 à Sydney, le 20 à Zurich et à New York ; écrit avec un décalage, le même instant.
    expect(tache("2026-12-20T22:00:00Z", "Australia/Sydney").args.due_date).toBe("2026-12-21");
    expect(tache("2026-12-20T22:00:00Z", "Europe/Zurich").args.due_date).toBe("2026-12-20");
    expect(tache("2026-12-21T09:00:00+11:00", "America/New_York").args.due_date).toBe("2026-12-20");
    // Une date nue reste ce jour, quel que soit le fuseau.
    expect(tache("2026-12-20", "Pacific/Kiritimati").args.due_date).toBe("2026-12-20");
    // Sans fuseau : le jour que l'instant écrit.
    expect(tache("2026-12-21T09:00:00+11:00").args.due_date).toBe("2026-12-21");
    for (const v of ["2026-12-20xyz", "2026-12-20T09:00", "2026-12-20T09:00:00", "2026-02-30", "2026-02-30T09:00:00Z", "2026-12-20T24:00:00Z", "2026-12-20T09:00:00+1:00", "20.12.2026", 20261220, ["2026-12-20"]])
      expect(tache(v, "Europe/Zurich"), JSON.stringify(v)).toEqual({ refus: "forme", raison: "valeur hors de sa forme", champ: "due_date" });
    // Le second contrôle du Worker : la même forme.
    expect(ecritureSure("pipedrive", "create_activity", { subject: "Rappeler Ada", due_date: "2026-12-20" })).toBeUndefined();
    expect(ecritureSure("pipedrive", "create_activity", { subject: "Rappeler Ada", due_date: "2026-12-20xyz" })).toBe("due_date");
    expect(ecritureSure("pipedrive", "create_activity", { subject: "Rappeler Ada", due_date: "2026-12-20", type: "call" })).toBe("type");
    // Point 2 de la note du 13.12.2026 : la date est requise (l'action la demande) ; absente, nulle ou vide, la tâche est
    // refusée au sas comme au Worker, avant toute proposition.
    for (const args of [{ subject: "Rappeler Ada" }, { subject: "Rappeler Ada", due_date: null }, { subject: "Rappeler Ada", due_date: "" }]) {
      expect(ecritureControlee("pipedrive", "create_activity", args, [], "Europe/Zurich"), JSON.stringify(args)).toEqual({ refus: "vide", raison: "champ requis vide", champ: "due_date" });
      expect(ecritureSure("pipedrive", "create_activity", args), JSON.stringify(args)).toBe("due_date");
    }
    // Un instant dont le jour converti ne s'écrit plus AAAA-MM-JJ : refusé, jamais « 1-01-01 » ni « 10000-01-02 ».
    for (const [v, f] of [["0000-01-01T00:00Z", "Europe/Zurich"], ["9999-12-31T23:59-23:59", "Europe/Zurich"]])
      expect(tache(v, f), v).toEqual({ refus: "forme", raison: "valeur hors de sa forme", champ: "due_date" });
  });

  it("un champ exclu de l'offre d'une application à clé (WooCommerce transaction_id, choix de Julien du 13.12.2026) : refusé par tout chemin, même en lecture", () => {
    const COMMANDE = { type: "object", properties: { commande: { type: "string" }, etat: { type: "string" }, reference: { type: "string" } }, required: ["commande"] };
    const geste = (c: Json, genre = "engager") => () => lireGeste("ecommerce__essai", { genre, entree: COMMANDE, applications: { woocommerce: { outil: "update_order", entiers: ["id"], ...c } } });
    expect(geste({ champs: { commande: "id", etat: "status" } })).not.toThrow();
    expect(geste({ champs: { commande: "id", reference: "transaction_id" } })).toThrow(/woocommerce : champ « transaction_id » exclu de l'offre/);
    expect(geste({ champs: { commande: "id", reference: "transaction_id.valeur" } })).toThrow(/champ « transaction_id\.valeur » exclu de l'offre/);
    expect(geste({ champs: { commande: "id" }, constantes: { transaction_id: "pi_3Nabc" } })).toThrow(/champ « transaction_id » exclu de l'offre/);
    expect(geste({ champs: { commande: "id", reference: "transaction_id" } }, "lire")).toThrow(/champ « transaction_id » exclu de l'offre/);
  });
});

describe("la couture des écritures contrôlées", () => {
  it("chaque sortie du sas, relue par le Worker après son passage en JSON, passe son second contrôle ; un champ fermé hors de sa forme, non", () => {
    const lien = `${OFFRE}?a=1&b=2`;
    const sorties: [string, string, Json, unknown][] = [
      ["wordpress", "create_blog_post", { title: "Bilan [2026]", content: "Prix < 100 CHF\n\nA & B", excerpt: "A & B" }, []],
      ["wordpress", "create_blog_post", { title: "Prix < 100 CHF", content: `Voir la note [1] et [l'offre](${lien}).`, status: "draft", slug: "bilan" }, [`Le lien ${lien}`]],
      ["wordpress", "create_site_page", { title: "A & B", content: `## Bilan [2026]\n\n1. Prix < 100 CHF\n2. ${lien}`, parent: 0 }, [lien]],
      ["pandadoc", "send_document", { document_id: DOC, subject: "Contrat [v2]", message: "3 < 5, A & B", silent: false }, []],
      ["pandadoc", "send_document_reminder", { document_id: DOC, subject: "Contrat [v2]", message: "3 < 5" }, []],
      [
        "pandadoc", "create_document_from_template",
        {
          template_id: MODELE, name: "Contrat [v2]", recipients: [{ email: "client@exemple.ch", first_name: "A & B", role: "Client" }],
          tokens: '{"Client.Company":"3 < 5","Note":"[v2]"}', fields: { Prix: { value: "Prix < 100 CHF" } }, metadata: { dossier: "A & B" }, tags: ["[v2]"],
        },
        [],
      ],
      ["pandadoc", "create_contact", { email: "paul@exemple.ch", company: "A & B", city: "3 < 5" }, []],
      // Une coupe et une liste de nombres entre crochets (W11, seconde relecture), dans un titre, un corps et un extrait.
      ["wordpress", "create_blog_post", { title: "Citation […] [1, 2]", content: "Il dit [...] puis [1,2,3].\n\n- [1, 2] ici", excerpt: "Fin […]" }, []],
      ["wordpress", "create_site_page", { title: "Notes [1, 2]", content: "## Notes [...]\n\nVoir [1] et [2025].", status: "pending" }, []],
      ["pandadoc", "send_document", { document_id: DOC, subject: "Contrat […] [1, 2]", message: "Bonjour,\n\n[…] [1, 2]" }, []],
      ["pandadoc", "create_document_from_template", { template_id: MODELE, name: "Contrat", recipients: [{ email: "client@exemple.ch" }], tokens: { "Client.Company": "Acme" }, tags: ["a", "b"] }, []],
    ];
    for (const [app, nom, args, titulaire] of sorties) {
      const r = ecritureControlee(app, nom, args, titulaire);
      expect(r, `${nom} ${JSON.stringify(args)}`).not.toHaveProperty("refus");
      const recu = JSON.parse(JSON.stringify((r as Json).args)) as Json;
      expect(ecritureSure(app, nom, recu), `${nom} ${JSON.stringify(recu)}`).toBeUndefined();
    }
    // Ce que le sas refuse, le Worker le refuse aussi, champ par champ.
    expect(ecritureSure("wordpress", "create_blog_post", { title: "Annonce", content: "<p>x</p>", status: "publish" })).toBe("status");
    expect(ecritureSure("wordpress", "create_blog_post", { title: "Annonce", content: "<p>x</p>", status: "draft", author: 3 })).toBe("author");
    expect(ecritureSure("wordpress", "create_site_page", { title: "Annonce", content: "<p>x</p>", status: "draft", acf: {} })).toBe("acf");
    expect(ecritureSure("pandadoc", "send_document", { document_id: DOC, sender_email: "patron@exemple.ch" })).toBe("sender_email");
    expect(ecritureSure("pandadoc", "create_document_from_template", { template_id: MODELE, name: "x", recipients: [{ email: "x@exemple.ch", note: "y" }] })).toBe("recipients.0.note");
    expect(ecritureSure("wordpress", "create_blog_post", { title: "Annonce", content: '<p><a href="javascript&#58;alert(1)">x</a></p>', status: "draft" })).toBe("content");
  });

  it("la table : deux écritures de WordPress (des créations), cinq de PandaDoc, huit de Pipedrive, deux de HubSpot, rien d'autre ; figée", () => {
    const article = { title: "titre", content: "article", excerpt: "article" };
    const contact = Object.fromEntries(["first_name", "last_name", "company", "job_title", "street_address", "city", "state", "postal_code", "country"].map((k) => [k, "texte"]));
    expect(ECRITURES_CONTROLEES).toEqual({
      wordpress: { create_blog_post: article, create_site_page: article },
      pandadoc: {
        create_document_from_template: { name: "ligne", recipients: "destinataires", fields: "donnees", tokens: "variables", metadata: "donnees", tags: "textes" },
        send_document: { subject: "ligne", message: "texte" },
        send_document_reminder: { subject: "ligne", message: "texte" },
        create_contact: contact,
        update_contact: contact,
      },
      // La personne créée de Pipedrive et le contact de HubSpot, la tâche de HubSpot : P1 (décision de Julien du 13.12.2026).
      // P2 (17.12.2026) : la note, l'affaire, l'étape, la personne et ses champs personnalisés.
      pipedrive: {
        create_activity: { subject: "ligne", note: "texte" }, create_person: { first_name: "ligne", last_name: "ligne" }, add_note: { content: "texte" },
        create_deal: { title: "ligne", pipeline: "ligne", stage: "ligne" }, update_deal_stage: { stage: "ligne", current_stage: "ligne" },
        update_person: { first_name: "ligne", current_first_name: "ligne", last_name: "ligne", current_last_name: "ligne" },
        update_deal_field: { field: "ligne", field_value: "texte", current_field_value: "texte" },
        update_person_field: { field: "ligne", field_value: "texte", current_field_value: "texte" },
      },
      // W16 : la note et l'affaire de HubSpot ; la note de Salesforce, de Capsule et de Dynamics 365, l'affaire de Dynamics 365.
      hubspot: {
        HUBSPOT_CREATE_TASK: { hs_task_subject: "ligne", hs_task_body: "texte" }, HUBSPOT_CREATE_CONTACT: { firstname: "ligne", lastname: "ligne" },
        HUBSPOT_CREATE_NOTE: { hs_note_body: "texte" }, HUBSPOT_CREATE_DEAL: { dealname: "ligne" },
      },
      // Le lot N2 (décisions de Julien du 14.12.2026) : le contact et la tâche de Close et de folk, les brouillons de MailerLite et de Brevo.
      close: { create_contact_ai: { name: "ligne" }, create_task: { text: "texte" } },
      folk: { create_person_ai: { firstName: "ligne", lastName: "ligne" }, create_task: { title: "ligne", description: "texte" } },
      mailerlite: { create_campaign_draft: { name: "ligne", subject: "ligne" } },
      brevo: { create_email_campaign: { name: "ligne", subject: "ligne", preview_text: "ligne" } },
      // Le lot A1 : la page créée dans Coda (test/workflows-a1-documents.test.ts) ; W15 : le texte ajouté à la fin d'une page Coda
      // et les cellules d'une ligne modifiée (test/workflows-w15-*.test.ts).
      coda: { create_page: { name: "ligne", content: "texte" }, update_page: { content: "texte" }, update_row_by_id: { cells: "cellules" } },
      // Le lot A2 : le contact et la tâche des cinq CRM portés (test/workflows-a2.test.ts).
      salesforce: { SALESFORCE_CREATE_CONTACT: { first_name: "ligne", last_name: "ligne" }, SALESFORCE_CREATE_NOTE: { title: "ligne", body: "texte" } },
      zoho: { ZOHO_CREATE_CONTACT: { first_name: "ligne", last_name: "ligne" } },
      attio: { ATTIO_CREATE_TASK: { content: "ligne" } },
      capsule_crm: { CAPSULE_CRM_CREATE_PARTY: { firstName: "ligne", lastName: "ligne" }, CAPSULE_CRM_CREATE_TASK: { description: "ligne", detail: "texte" }, CAPSULE_CRM_CREATE_ENTRY: { content: "texte" } },
      dynamics365: {
        DYNAMICS365_DYNAMICSCRM_CREATE_CONTACT: { firstname: "ligne", lastname: "ligne" }, DYNAMICS365_CREATE_TASK: { subject: "ligne", description: "texte" },
        DYNAMICS365_CREATE_ANNOTATION: { subject: "ligne", note_text: "texte" }, DYNAMICS365_DYNAMICSCRM_CREATE_OPPORTUNITY: { name: "ligne" },
      },
      // Le lot A3 : la réponse à un ticket Freshservice (test/workflows-a3.test.ts).
      // W18 : la note privée d'un ticket Freshservice (test/workflows-w18-support.test.ts).
      freshservice: { ai_reply_to_ticket: { body: "texte" }, ai_add_ticket_note: { body: "texte" } },
      // Le lot A7 : l'article en brouillon de Ghost (test/workflows-a7.test.ts) ; W19 : la page, de même.
      ghost: { ghost_create_post: { title: "ligne", html: "article" }, ghost_create_page: { title: "ligne", html: "article" } },
    });
    expect(Object.isFrozen(ECRITURES_CONTROLEES) && Object.isFrozen(ECRITURES_CONTROLEES.wordpress) && Object.isFrozen(ECRITURES_CONTROLEES.wordpress.create_blog_post)).toBe(true);
    expect(Object.isFrozen(ECRITURES_CONTROLEES.pipedrive) && Object.isFrozen(ECRITURES_CONTROLEES.pipedrive.create_activity) && Object.isFrozen(CHAMPS_FERMES.pipedrive.create_activity)).toBe(true);
    expect(Object.isFrozen(ECRITURES_CONTROLEES.pipedrive.create_person) && Object.isFrozen(CHAMPS_FERMES.pipedrive.create_person) && Object.isFrozen(ECRITURES_CONTROLEES.hubspot.HUBSPOT_CREATE_CONTACT)).toBe(true);
    for (const [a, o] of [["wordpress", "create_comment"], ["wordpress", "update_blog_post"], ["wordpress", "update_page"], ["wordpress", "toString"], ["notion", "create_blog_post"], ["__proto__", "x"], ["wordpress", "__proto__"]])
      expect(champsControles(a, o), `${a} ${o}`).toBeUndefined();
  });

  it("hors de la table, les arguments tels quels ; dans la table, chaque champ contrôlé converti une fois, les autres intacts", () => {
    const hors = { content: "<b>brut</b>" };
    expect(ecritureControlee("notion", "create_page", hors, [])).toEqual({ args: hors });
    expect((ecritureControlee("wordpress", "trash_post", hors, []) as Json).args).toBe(hors);
    const args = { title: "L'offre <d'hiver>", content: "## Ouverture\n\nVoir [l'offre](https://exemple-client.ch/offre).\n\n<script>x</script>", excerpt: "En **bref**", slug: "offre" };
    const r = ecritureControlee("wordpress", "create_blog_post", args, [`Mets le lien ${OFFRE}`]) as Json;
    expect(r.args).toEqual({
      slug: "offre",
      status: "draft",
      title: (titreEnHtml(args.title, [OFFRE]) as Json).html,
      content: (articleEnHtml(args.content, [OFFRE]) as Json).html,
      excerpt: (articleEnHtml(args.excerpt, []) as Json).html,
    });
    expect(r.args.content).toContain(`<a href="${OFFRE}">l&#39;offre</a>`);
    expect(r.args.content).toContain("&lt;script&gt;x&lt;/script&gt;");
    // Les arguments reçus ne sont jamais modifiés.
    expect(args.content).toContain("<script>");
    // Un champ absent reste absent ; le statut d'une création, absent, est posé (W11, relecture).
    expect(Object.keys((ecritureControlee("wordpress", "create_site_page", { slug: "horaires", excerpt: "Court" }, []) as Json).args)).toEqual(["slug", "excerpt", "status"]);
    // La lecture d'une écriture convertie : sans balise, nos échappements défaits ; le reste tel quel.
    const lue = ecritureLue("wordpress", "create_blog_post", r.args)!;
    expect(lue.title).toBe("L'offre <d'hiver>");
    expect(lue.content).toContain("Voir  l'offre .");
    expect(lue.content).toContain("<script>x</script>");
    expect(ecritureLue("wordpress", "trash_post", r.args)).toBeUndefined();
  });

  it("le reste d'une écriture WordPress est fermé : un champ hors de la liste, ou une valeur hors de sa forme, refusés", () => {
    // Brevo, MailerLite, Close et folk : le lot N2, dans l'ordre des fichiers (le rang de leur clé).
    // Capsule : le lot A2, la date seule de sa tâche. Google Sheets et Google Docs (G) : l'adresse d'un classeur ou d'un document, d'une lecture.
    expect(Object.keys(CHAMPS_FERMES)).toEqual(["brevo", "mailerlite", "close", "folk", "wordpress", "pandadoc", "pipedrive", "coda", "capsule_crm", "freshservice", "ghost", "googlesheets", "googledocs"]);
    for (const a of ["wordpress", "pandadoc", "pipedrive"]) expect(Object.keys(CHAMPS_FERMES[a]), a).toEqual(Object.keys(ECRITURES_CONTROLEES[a]));
    // La tâche Pipedrive : sa date seule, en plus de ses deux textes ; ni son type ni une heure (posés par l'action, ou jamais).
    // P3 : son affaire, un identifiant que seule une fiche lue pose (crm__creer_tache_affaire_lue).
    expect(Object.keys(champsFermes("pipedrive", "create_activity")!)).toEqual(["due_date", "deal_id"]);
    expect(Object.isFrozen(CHAMPS_FERMES.wordpress.create_blog_post) && Object.isFrozen(CHAMPS_FERMES.wordpress.create_site_page) && Object.isFrozen(CHAMPS_FERMES.pandadoc.send_document)).toBe(true);
    // Ni l'auteur d'un article : refusé (« champ »).
    const article = ["status", "date", "slug", "featured_media", "comment_status", "ping_status", "categories", "tags", "sticky", "format"];
    const page = ["status", "date", "slug", "featured_media", "comment_status", "ping_status", "parent", "menu_order"];
    expect(Object.keys(champsFermes("wordpress", "create_blog_post")!)).toEqual(article);
    expect(Object.keys(champsFermes("wordpress", "create_site_page")!)).toEqual(page);
    for (const n of ["update_blog_post", "update_page"]) expect(champsFermes("wordpress", n), n).toBeUndefined();
    // Ni l'expéditeur d'un document.
    expect(Object.keys(champsFermes("pandadoc", "create_document_from_template")!)).toEqual(["template_id", "folder_id", "wait_until_ready"]);
    expect(Object.keys(champsFermes("pandadoc", "send_document")!)).toEqual(["document_id", "silent"]);
    expect(Object.keys(champsFermes("pandadoc", "send_document_reminder")!)).toEqual(["document_id", "recipient_ids"]);
    expect(Object.keys(champsFermes("pandadoc", "create_contact")!)).toEqual(["email", "phone"]);
    expect(Object.keys(champsFermes("pandadoc", "update_contact")!)).toEqual(["email", "phone", "contact_id"]);

    const base = { title: "Annonce", content: "Bonjour" };
    const essai = (outil: string, plus: Json) => ecritureControlee("wordpress", outil, { ...base, ...plus }, []);
    // Chaque champ fermé, bien formé : il part tel quel ; null et « » ne portent rien.
    const bons = {
      status: "draft", date: "2030-01-31T09:00:00", slug: "ouverture-été_2030", featured_media: 0, comment_status: "closed", ping_status: "open",
      categories: [4, "7"], tags: [], sticky: "true", format: "standard",
    };
    expect((essai("create_blog_post", bons) as Json).args).toMatchObject(bons);
    expect((essai("create_blog_post", { status: "pending" }) as Json).args).toMatchObject({ status: "pending" });
    expect((essai("create_blog_post", { date: "2030-01-31T09:00:00Z", slug: null, tags: "" }) as Json).args).toMatchObject({ slug: null, tags: "" });
    expect((essai("create_site_page", { parent: 0, menu_order: -2, status: "pending" }) as Json).args).toMatchObject({ parent: 0, menu_order: -2 });
    // Un champ hors de la liste : « acf », « meta », ce que l'intégration ajouterait demain, un champ d'article sur une page.
    for (const [outil, champ, v] of [
      ["create_blog_post", "acf", { encart: "<script>x</script>" }],
      ["create_blog_post", "acf", {}],
      ["create_blog_post", "meta", { cle: "valeur" }],
      ["create_site_page", "template", "pleine-largeur"],
      ["create_site_page", "sticky", "true"],
      ["create_blog_post", "parent", 2],
      ["create_blog_post", "__proto__", 1],
      ["create_blog_post", "author", 3],
      ["create_site_page", "author", 1],
      // L'identifiant d'un article ou d'une page à modifier : aucune modification n'est offerte.
      ["create_blog_post", "post_id", 9],
      ["create_site_page", "page_id", 12],
    ] as const)
      expect(ecritureControlee("wordpress", outil, JSON.parse(JSON.stringify({ ...base, [champ]: v })), []), `${outil} ${champ}`).toMatchObject({ refus: "champ", champ });
    // Une valeur hors de sa forme.
    for (const [champ, v] of [
      ["status", "<b>publish</b>"], ["status", "trash"], ["status", "publish"], ["status", "private"], ["status", "future"], ["date", "le 3 mars"], ["date", "2030-01-31 09:00:00"],
      ["slug", "<b>offre</b>"], ["slug", "offre d'hiver"], ["slug", "x".repeat(201)], ["featured_media", -1], ["featured_media", "5"], ["categories", ["<b>"]], ["categories", [0]], ["categories", "4"],
      ["tags", Array.from({ length: 101 }, (_, i) => i + 1)], ["sticky", true], ["format", "html"], ["comment_status", "Open"],
    ] as const)
      expect(essai("create_blog_post", { [champ]: v }), `${champ} ${JSON.stringify(v)}`).toMatchObject({ refus: "forme", champ });
    expect(essai("create_site_page", { parent: "12" })).toMatchObject({ refus: "forme", champ: "parent" });
    expect(essai("create_site_page", { menu_order: 2.5 })).toMatchObject({ refus: "forme", champ: "menu_order" });
  });

  it("un refus nomme son champ : le premier qui ne passe pas ; un champ qui n'est pas une chaîne est refusé", () => {
    expect(ecritureControlee("wordpress", "create_blog_post", { title: "Annonce", content: `Voir ${PIEGE}` }, [])).toMatchObject({ refus: "lien", champ: "content" });
    expect(ecritureControlee("wordpress", "create_site_page", { title: `Voir ${PIEGE}`, content: "x" }, [])).toMatchObject({ refus: "lien", champ: "title" });
    expect(ecritureControlee("wordpress", "create_site_page", { title: "Page", content: "x", excerpt: `Voir ${PIEGE}` }, [])).toMatchObject({ refus: "lien", champ: "excerpt" });
    expect(ecritureControlee("wordpress", "create_blog_post", { title: "Annonce", content: { raw: "<script>" } }, [])).toMatchObject({ refus: "vide", champ: "content" });
    expect(ecritureControlee("wordpress", "create_blog_post", { title: "  ", content: "x" }, [])).toMatchObject({ refus: "vide", champ: "title" });
    // PandaDoc : un texte simple, jamais échappé ; une balise ou un lien non écrit, refusés.
    expect(ecritureControlee("pandadoc", "send_document", { document_id: DOC, subject: "Contrat « Alpha & Fils »", message: "Bonjour,\n\nÀ signer." }, [])).toEqual({
      args: { document_id: DOC, subject: "Contrat « Alpha & Fils »", message: "Bonjour,\n\nÀ signer." },
    });
    expect(ecritureControlee("pandadoc", "send_document", { document_id: DOC, message: `Signez ici ${PIEGE}` }, [])).toMatchObject({ refus: "lien", champ: "message" });
    expect(ecritureControlee("pandadoc", "send_document_reminder", { document_id: DOC, subject: "<b>Rappel</b>" }, [])).toMatchObject({ refus: "balise", champ: "subject" });
    expect(ecritureControlee("pandadoc", "send_document", { document_id: DOC, message: `Le détail : ${OFFRE}` }, [OFFRE])).toMatchObject({ args: { message: `Le détail : ${OFFRE}` } });
  });

  it("PandaDoc fermé comme WordPress : le nom, les destinataires, les champs, les variables, les métadonnées et les étiquettes contrôlés en profondeur", () => {
    const cree = (plus: Json, titulaire: unknown = []) => ecritureControlee("pandadoc", "create_document_from_template", { template_id: MODELE, name: "Contrat Alpha", ...plus }, titulaire);
    const complet = {
      folder_id: "DossierEssai00001",
      wait_until_ready: false,
      recipients: [{ email: "client@exemple.ch", first_name: "Paul", last_name: "Martin", role: "Client", phone: "+41 22 555 01 02", signing_order: 1 }],
      fields: { prix: { value: "1 200 CHF" }, signe: true, quantite: 3, vide: "" },
      tokens: [{ name: "Client.Company", value: "Alpha & Fils" }],
      metadata: { dossier: "A-12" },
      tags: ["contrat", "2026"],
    };
    expect((cree(complet) as Json).args).toEqual({ template_id: MODELE, name: "Contrat Alpha", ...complet });
    // En texte JSON (le schéma du Worker) : lu, contrôlé, réécrit.
    expect((cree({ fields: '{"prix":{"value":"1 200 CHF"}}', tokens: "[]" }) as Json).args).toMatchObject({ fields: '{"prix":{"value":"1 200 CHF"}}', tokens: "[]" });
    // Chaque texte, à toute profondeur, noms compris : une balise ou un lien non écrit refusés, avec son chemin.
    for (const [plus, refus, champ] of [
      [{ name: "Contrat <b>" }, "balise", "name"],
      [{ name: `Contrat - signez sur ${PIEGE}` }, "lien", "name"],
      [{ recipients: [{ email: "client@exemple.ch", first_name: `Voir ${PIEGE}` }] }, "lien", "recipients.0.first_name"],
      [{ recipients: [{ email: "client@exemple.ch", last_name: "<img src=x>" }] }, "balise", "recipients.0.last_name"],
      [{ fields: { prix: { value: `<a href="${PIEGE}">x</a>` } } }, "balise", "fields.prix.value"],
      [{ fields: JSON.stringify({ lien: { value: `Voir ${PIEGE}` } }) }, "lien", "fields.lien.value"],
      [{ tokens: [{ name: "Client.Company", value: `<a href="${PIEGE}">ACME</a>` }] }, "balise", "tokens.0.value"],
      [{ tokens: { [`<b>x</b>`]: "y" } }, "balise", "tokens.<b>x</b>"],
      [{ metadata: { note: `${PIEGE}` } }, "lien", "metadata.note"],
      [{ tags: ["contrat", "<script>"] }, "balise", "tags.1"],
    ] as const)
      expect(cree(plus), JSON.stringify(plus)).toMatchObject({ refus, champ });
    // Une adresse, un rôle, un ordre ou un téléphone hors de leur forme ; une clé de destinataire hors de la liste.
    for (const [plus, refus, champ] of [
      [{ recipients: [{ email: "Paul <client@exemple.ch>" }] }, "forme", "recipients.0.email"],
      [{ recipients: [{ email: "client@exemple.ch", role: "<Client>" }] }, "forme", "recipients.0.role"],
      [{ recipients: [{ email: "client@exemple.ch", signing_order: "1" }] }, "forme", "recipients.0.signing_order"],
      [{ recipients: [{ email: "client@exemple.ch", phone: "appelez https://piege.example" }] }, "forme", "recipients.0.phone"],
      [{ recipients: [{ email: "client@exemple.ch", redirect: PIEGE }] }, "champ", "recipients.0.redirect"],
      [{ recipients: "client@exemple.ch" }, "forme", "recipients"],
      [{ recipients: Array.from({ length: 51 }, () => ({ email: "client@exemple.ch" })) }, "forme", "recipients"],
      [{ fields: "{pas du json" }, "forme", "fields"],
      [{ fields: { a: { b: { c: { d: { e: "trop profond" } } } } } }, "forme", "fields.a.b.c.d.e"],
      [{ tags: "contrat" }, "forme", "tags"],
      [{ template_id: "TplCourt" }, "forme", "template_id"],
      [{ folder_id: `../${PIEGE}` }, "forme", "folder_id"],
      [{ wait_until_ready: "false" }, "forme", "wait_until_ready"],
      [{ content_placeholders: [] }, "champ", "content_placeholders"],
    ] as const)
      expect(cree(plus), JSON.stringify(plus)).toMatchObject({ refus, champ });
    // Un lien écrit par le titulaire passe, dans le nom comme dans une variable.
    expect((cree({ name: `Contrat ${OFFRE}`, tokens: { lien: OFFRE } }, [`Le contrat ${OFFRE}`]) as Json).args).toMatchObject({ name: `Contrat ${OFFRE}`, tokens: { lien: OFFRE } });

    // L'envoi : l'expéditeur n'est pas dans la liste fermée ; un identifiant hors de sa forme.
    expect(ecritureControlee("pandadoc", "send_document", { document_id: DOC, subject: "Contrat", sender_email: "patron@exemple.ch" }, [])).toMatchObject({ refus: "champ", champ: "sender_email" });
    expect(ecritureControlee("pandadoc", "send_document", { document_id: "../x", subject: "Contrat" }, [])).toMatchObject({ refus: "forme", champ: "document_id" });
    expect((ecritureControlee("pandadoc", "send_document", { document_id: DOC, silent: true, subject: "Contrat", message: "Bonjour" }, []) as Json).args).toEqual({ document_id: DOC, silent: true, subject: "Contrat", message: "Bonjour" });
    expect(ecritureControlee("pandadoc", "send_document_reminder", { document_id: DOC, recipient_ids: ["RecEssai0001RecEssai"] }, [])).toMatchObject({ args: { recipient_ids: ["RecEssai0001RecEssai"] } });
    expect(ecritureControlee("pandadoc", "send_document_reminder", { document_id: DOC, recipient_ids: [PIEGE] }, [])).toMatchObject({ refus: "forme", champ: "recipient_ids" });
    // Un contact : ses textes contrôlés, son adresse à sa forme.
    expect((ecritureControlee("pandadoc", "create_contact", { email: "paul@exemple.ch", first_name: "Paul", company: "Alpha & Fils", phone: "+41 22 555 01 02" }, []) as Json).args).toEqual({
      email: "paul@exemple.ch", first_name: "Paul", company: "Alpha & Fils", phone: "+41 22 555 01 02",
    });
    expect(ecritureControlee("pandadoc", "create_contact", { email: "paul@exemple.ch", company: `Voir ${PIEGE}` }, [])).toMatchObject({ refus: "lien", champ: "company" });
    expect(ecritureControlee("pandadoc", "create_contact", { email: "paul@exemple.ch", job_title: "<b>PDG</b>" }, [])).toMatchObject({ refus: "balise", champ: "job_title" });
    expect(ecritureControlee("pandadoc", "create_contact", { email: "Paul <paul@exemple.ch>" }, [])).toMatchObject({ refus: "forme", champ: "email" });
    expect(ecritureControlee("pandadoc", "update_contact", { contact_id: "../x", city: "Genève" }, [])).toMatchObject({ refus: "forme", champ: "contact_id" });
  });

  it("un champ contrôlé vide : retiré s'il n'est pas requis par l'intégration, refusé s'il l'est ; une modification n'efface rien", () => {
    // Une modification : le champ vide n'y change rien, il est retiré.
    expect((ecritureControlee("pandadoc", "update_contact", { contact_id: "ContactEssai00001", first_name: "", city: null, company: "Alpha" }, []) as Json).args).toEqual({
      contact_id: "ContactEssai00001", company: "Alpha",
    });
    // Une création : un champ facultatif vide est retiré, la piece le laisserait de côté ; l'appel n'est pas refusé.
    expect((ecritureControlee("wordpress", "create_blog_post", { title: "Annonce", content: "Bonjour", excerpt: "" }, []) as Json).args).toEqual({ title: "Annonce", content: "<p>Bonjour</p>", status: "draft" });
    expect((ecritureControlee("wordpress", "create_site_page", { title: "Page", content: "x", excerpt: null }, []) as Json).args).toEqual({ title: "Page", content: "<p>x</p>", status: "draft" });
    expect((ecritureControlee("pandadoc", "create_contact", { email: "paul@exemple.ch", first_name: "", company: "", city: null, job_title: "PDG" }, []) as Json).args).toEqual({
      email: "paul@exemple.ch", job_title: "PDG",
    });
    expect((ecritureControlee("pandadoc", "send_document", { document_id: DOC, subject: "", message: "" }, []) as Json).args).toEqual({ document_id: DOC });
    expect((ecritureControlee("pandadoc", "create_document_from_template", { template_id: MODELE, name: "Contrat", recipients: [{ email: "client@exemple.ch" }], tokens: "", tags: null }, []) as Json).args).toEqual({
      template_id: MODELE, name: "Contrat", recipients: [{ email: "client@exemple.ch" }],
    });
    // Un champ vide qui n'est pas un texte contrôlé reste tel quel (null et « » ne portent rien).
    expect((ecritureControlee("wordpress", "create_blog_post", { slug: "", title: "Nouveau", content: "x" }, []) as Json).args).toEqual({ slug: "", title: "Nouveau", content: "<p>x</p>", status: "draft" });
    // Un vide fait d'espaces n'est pas vide pour la création : refusé.
    expect(ecritureControlee("wordpress", "create_blog_post", { title: "   ", content: "x" }, [])).toMatchObject({ refus: "vide", champ: "title" });
    expect(ecritureControlee("pandadoc", "create_contact", { email: "paul@exemple.ch", company: "  " }, [])).toMatchObject({ refus: "vide", champ: "company" });
    // Un champ requis par l'intégration, vide : refusé.
    expect(ecritureControlee("wordpress", "create_blog_post", { title: "", content: "Bonjour" }, [])).toMatchObject({ refus: "vide", champ: "title" });
    expect(ecritureControlee("wordpress", "create_site_page", { title: "Page", content: null }, [])).toMatchObject({ refus: "vide", champ: "content" });
    expect(ecritureControlee("pandadoc", "create_document_from_template", { template_id: MODELE, name: "", recipients: [{ email: "client@exemple.ch" }] }, [])).toMatchObject({ refus: "vide", champ: "name" });
    expect(ecritureControlee("pandadoc", "create_document_from_template", { template_id: MODELE, name: "Contrat", recipients: null }, [])).toMatchObject({ refus: "vide", champ: "recipients" });
  });

  it("des arguments convertis plus longs que ce que le relais accepte : refusés avant toute proposition (« long »)", () => {
    expect(ARGUMENTS_MAX).toBe(50_000);
    // Un article de 40 000 signes passe sa borne (100 000), mais converti en HTML échappé il dépasse celle du relais.
    const corps = "L'été & « l'hiver » ".repeat(2_000);
    expect(corps.length).toBeLessThan(ARTICLE_MAX);
    expect(JSON.stringify({ title: "Annonce", content: corps }).length).toBeLessThan(ARGUMENTS_MAX);
    expect(ecritureControlee("wordpress", "create_blog_post", { title: "Annonce", content: corps }, [])).toMatchObject({ refus: "long", champ: "content" });
    const court = "L'été & « l'hiver » ".repeat(1_000);
    const r = ecritureControlee("wordpress", "create_blog_post", { title: "Annonce", content: court }, []) as Json;
    expect(JSON.stringify(r.args).length).toBeLessThanOrEqual(ARGUMENTS_MAX);
    // Des variables d'un document à signer, réparties sur plusieurs champs : le total compte.
    const variables = Object.fromEntries(Array.from({ length: 400 }, (_, i) => [`v${i}`, "x".repeat(60)]));
    expect(ecritureControlee("pandadoc", "create_document_from_template", { template_id: MODELE, name: "Contrat", tokens: variables, fields: variables }, [])).toMatchObject({ refus: "long" });
  });
});

describe("dans le sas : un appel direct d'un agent", () => {
  it("un article : le titre, le corps et l'extrait convertis avant la proposition, proposés tels qu'ils partent, reçus une fois", async () => {
    const { jeton, titulaire } = await titulaireAvec("w11-direct-article@exemple.fr", "wordpress");
    const entree = {
      title: "Nouveautés <b>d'hiver</b>",
      content: `## Ouverture\n\nVoir [l'offre](${OFFRE}) et ${OFFRE} ici.\n\n<script>alert(1)</script> [1]\n\n- **Un**\n- *Deux*`,
      excerpt: `En bref : <img src=x onerror=alert(1)> ${OFFRE}`,
    };
    const r = await outil(jeton, "t_k-wordpress__create_blog_post", entree);
    expect(r.actions[0]).toMatchObject({ decision: "proposer" });
    expect(await ecritures()).toEqual([]);
    const e = await entreeProposee(titulaire, r.actions[0].aValider as number);
    const sesMots = [message("t_k-wordpress__create_blog_post", entree)];
    expect(e).toEqual({
      title: (titreEnHtml(entree.title, sesMots) as Json).html,
      content: (articleEnHtml(entree.content, sesMots) as Json).html,
      excerpt: (articleEnHtml(entree.excerpt, sesMots) as Json).html,
      status: "draft",
    });
    expect(e.title).toBe("Nouveautés &lt;b&gt;d&#39;hiver&lt;/b&gt;");
    expect(e.content).toContain(`<a href="${OFFRE}">l&#39;offre</a>`);
    expect(e.content).toContain("&lt;script&gt;alert(1)&lt;/script&gt; &#91;1&#93;");
    expect(e.content).not.toMatch(/<script|<img|\[1\]/);
    expect(e.excerpt).toContain("&lt;img src=x onerror=alert(1)&gt;");
    // Le « oui » : la valeur proposée part telle quelle, convertie une seule fois.
    expect((await oui(titulaire, r.actions[0].aValider as number)).corps).toMatchObject({ etat: "valide" });
    const recues = await ecritures();
    expect(recues).toHaveLength(1);
    expect(recues[0]).toMatchObject({ hote: "blog.exemple-client.ch", methode: "POST", chemin: "/wp-json/wp/v2/posts" });
    expect(recues[0].corps).toMatchObject({ title: e.title, content: e.content, excerpt: e.excerpt, status: "draft" });
    expect(decoder(recues[0].corps.content)).toContain("<script>alert(1)</script> [1]");
    expect(recues[0].corps.content).not.toContain("&amp;");
  });

  it("un lien que le titulaire n'a pas écrit : refusé avant toute proposition, rien ne part ; sans lui, l'article est proposé", async () => {
    const { jeton, titulaire } = await titulaireAvec("w11-direct-lien@exemple.fr", "wordpress");
    for (const entree of [
      { title: "Nouveautés", content: `Plus d'infos : ${PIEGE}` },
      { title: "Nouveautés", content: `Voir [l'offre](${PIEGE})` },
      { title: `Voir ${PIEGE}`, content: "Bonjour" },
      { title: "Nouveautés", content: "Bonjour", excerpt: `Voir ${PIEGE}` },
    ]) {
      const r = await outilCache(jeton, "t_k-wordpress__create_blog_post", entree);
      expect(r.actions[0], JSON.stringify(entree)).toMatchObject({ decision: "refuser", raison: "écriture refusée" });
    }
    expect(await propositions(titulaire)).toEqual([]);
    expect(await compteur(titulaire, "ecritures_refusees")).toBe(4);
    // Le même lien, écrit par le titulaire dans son message : il passe.
    expect((await outil(jeton, "t_k-wordpress__create_blog_post", { title: "Nouveautés", content: `Plus d'infos : ${PIEGE}` })).actions[0]).toMatchObject({ decision: "proposer" });
    expect((await outilCache(jeton, "t_k-wordpress__create_blog_post", { title: "Nouveautés", content: "Bonjour" })).actions[0]).toMatchObject({ decision: "proposer" });
    expect(await ecritures()).toEqual([]);
  });

  it("après une lecture dans le même tour, même un lien écrit par le titulaire est refusé", async () => {
    const { jeton, titulaire } = await titulaireAvec("w11-direct-apres-lecture@exemple.fr", "wordpress");
    const suite = (contenu: string) =>
      appel("/messages", jeton, { texte: `SUITE ${JSON.stringify([["t_k-wordpress__get_post_by_id", { post_id: 7 }], ["t_k-wordpress__create_blog_post", { title: "Suite", content: contenu }]])}` });
    const avec = (await suite(`Voir ${OFFRE}`)).corps as Json;
    expect(avec.actions.map((x: Json) => x.decision)).toEqual(["lu", "refuser"]);
    expect(avec.actions[1].raison).toBe("écriture refusée");
    const sans = (await suite("Sans lien.")).corps as Json;
    expect(sans.actions.map((x: Json) => x.decision)).toEqual(["lu", "proposer"]);
  });

  it("un champ hors de la liste fermée (« acf », « meta ») ou une valeur hors de sa forme : refusés avant toute proposition ; les autres partent tels quels", async () => {
    const { jeton, titulaire } = await titulaireAvec("w11-direct-acf@exemple.fr", "wordpress");
    for (const entree of [
      { title: "Annonce", content: "Bonjour", acf: { encart: "<script>alert(1)</script>" } },
      { title: "Annonce", content: "Bonjour", meta: { cle: "valeur" } },
      { title: "Annonce", content: "Bonjour", slug: "<b>offre</b>" },
    ]) {
      const r = await outil(jeton, "t_k-wordpress__create_blog_post", entree);
      expect(r.actions[0], JSON.stringify(entree)).toMatchObject({ decision: "refuser", raison: "écriture refusée" });
    }
    // Un statut hors de sa liste : le schéma de l'outil le refuse avant le sas.
    expect((await outil(jeton, "t_k-wordpress__create_blog_post", { title: "Annonce", content: "Bonjour", status: "<b>publish</b>" })).actions[0]).toMatchObject({ decision: "refuser" });
    expect(await propositions(titulaire)).toEqual([]);
    expect(await compteur(titulaire, "ecritures_refusees")).toBe(3);
    const fermes = { status: "draft", slug: "ouverture-2030", categories: [4, 7], sticky: "true", comment_status: "closed" };
    const r = await outil(jeton, "t_k-wordpress__create_blog_post", { title: "Annonce", content: "Bonjour", ...fermes });
    expect(r.actions[0]).toMatchObject({ decision: "proposer" });
    expect(await entreeProposee(titulaire, r.actions[0].aValider as number)).toEqual({ title: "Annonce", content: "<p>Bonjour</p>", ...fermes });
    expect((await oui(titulaire, r.actions[0].aValider as number)).corps).toMatchObject({ etat: "valide" });
    const [recue] = await ecritures();
    expect(recue).toMatchObject({ methode: "POST", chemin: "/wp-json/wp/v2/posts", corps: { title: "Annonce", content: "<p>Bonjour</p>", status: "draft", slug: "ouverture-2030", categories: [4, 7], sticky: true, comment_status: "closed" } });
    expect(Object.keys(recue.corps)).not.toContain("acf");
  });

  it("une page créée : son titre, son corps et son extrait convertis ; reçue par le site ; modifier une page ou un article n'est pas offert", async () => {
    const { jeton, titulaire } = await titulaireAvec("w11-direct-page@exemple.fr", "wordpress");
    const entree = { title: "À propos & horaires", content: "Nous **ouvrons** le 3 mars.\n\n1. Lundi\n2. Mardi", excerpt: "Ouverture & horaires" };
    const r = await outil(jeton, "t_k-wordpress__create_site_page", entree);
    expect(r.actions[0]).toMatchObject({ decision: "proposer" });
    const e = await entreeProposee(titulaire, r.actions[0].aValider as number);
    expect(e).toEqual({
      title: "À propos &amp; horaires",
      content: "<p>Nous <strong>ouvrons</strong> le 3 mars.</p>\n<ol>\n<li>Lundi</li>\n<li>Mardi</li>\n</ol>",
      excerpt: "<p>Ouverture &amp; horaires</p>",
      status: "draft",
    });
    expect((await oui(titulaire, r.actions[0].aValider as number)).corps).toMatchObject({ etat: "valide" });
    const [recue] = await ecritures();
    expect(recue).toMatchObject({ methode: "POST", chemin: "/wp-json/wp/v2/pages", corps: { title: e.title, content: e.content, excerpt: e.excerpt, status: "draft" } });
    // Sur une page ou un article déjà publiés, une modification mettrait le texte en ligne dès l'appel : ni offerte, ni faite.
    for (const [nom, args] of [["update_page", { page_id: 12, title: "Horaires" }], ["update_blog_post", { post_id: 7, title: "Horaires" }]] as const) {
      expect((await outil(jeton, `t_k-wordpress__${nom}`, args)).actions[0], nom).toMatchObject({ decision: "refuser", raison: "outil inconnu" });
      const refus = await workerB().executer({ application: "wordpress", action: nom, cle: WP, arguments: args }).then(() => "", (x: Error) => x.message);
      expect(refus, nom).toBe("outil tiers inconnu");
    }
    expect(await ecritures()).toHaveLength(1);
  });

  it("une règle du titulaire se lit dans l'article tel qu'il le lirait, à la proposition comme au « oui »", async () => {
    const { jeton, titulaire } = await titulaireAvec("w11-direct-regle@exemple.fr", "wordpress");
    const regle = () =>
      dans(titulaire, async (m) =>
        m.sql("INSERT INTO regles (texte_c, motif_c, domaine, dure, active, cree_le) VALUES (?, ?, NULL, 1, 1, ?)", await m.c("Jamais « l'offre Alpha »", "regles:texte"), await m.c("l'offre alpha", "regles:motif"), Date.now()),
      );
    const entree = { title: "Annonce", content: "Découvrez **l'offre Alpha** dès lundi." };
    // Proposée avant la règle ; la règle posée, le « oui » est refusé.
    const avant = await outil(jeton, "t_k-wordpress__create_blog_post", entree);
    expect(avant.actions[0]).toMatchObject({ decision: "proposer" });
    expect((await entreeProposee(titulaire, avant.actions[0].aValider as number)).content).toContain("l&#39;offre Alpha");
    await regle();
    expect(await oui(titulaire, avant.actions[0].aValider as number)).toMatchObject({ statut: 400, corps: { erreur: "interdit par une règle du titulaire" } });
    // La règle posée, l'appel est refusé tout de suite.
    expect((await outil(jeton, "t_k-wordpress__create_blog_post", entree)).actions[0]).toMatchObject({ decision: "refuser" });
    expect(await ecritures()).toEqual([]);
  });

  it("les écritures de texte hors de la table ne sont ni offertes ni faites", async () => {
    const { jeton, titulaire } = await titulaireAvec("w11-direct-exclues@exemple.fr", "wordpress");
    const gardes = await dans(titulaire, async (m) => gardesDe(m as unknown as VraiMagasin, "k-wordpress"));
    const noms = gardes.map((o) => o.nom);
    // Les champs que l'intégration offre pour les quatre écritures : chacun contrôlé ou fermé, « acf » d'un article et l'auteur
    // exceptés (refusés par le sas).
    for (const n of Object.keys(ECRITURES_CONTROLEES.wordpress)) {
      const offerts = Object.keys((gardes.find((o) => o.nom === n)!.schema as Json).properties).sort();
      const permis = [...Object.keys(champsControles("wordpress", n)!), ...Object.keys(champsFermes("wordpress", n)!)];
      expect(offerts.filter((c) => !permis.includes(c)), n).toEqual(n.endsWith("blog_post") ? ["acf", "author"] : ["author"]);
      expect(permis.filter((c) => !offerts.includes(c)), n).toEqual([]);
    }
    for (const n of ["create_comment", "create_category", "create_tag", "update_media_details", "update_blog_post", "update_page", "moderate_comment"]) expect(noms, n).not.toContain(n);
    for (const n of ["create_blog_post", "create_site_page", "trash_post", "delete_comment"]) expect(noms, n).toContain(n);
    const r = await outil(jeton, "t_k-wordpress__create_comment", { post: 7, content: "Bravo !" });
    expect(r.actions[0]).toMatchObject({ decision: "refuser", raison: "outil inconnu" });
    // Approuver un commentaire publierait le texte d'un inconnu, que la carte ne montre pas : ni offert, ni fait.
    expect((await outil(jeton, "t_k-wordpress__moderate_comment", { comment_id: 3, status: "approve" })).actions[0]).toMatchObject({ decision: "refuser", raison: "outil inconnu" });
    for (const action of ["create_comment", "create_tag", "moderate_comment"]) {
      const refus = await workerB().executer({ application: "wordpress", action, cle: WP, arguments: { post: 7, name: "x", content: "Bravo !", comment_id: 3, status: "approve" } }).then(
        () => "",
        (e: Error) => e.message,
      );
      expect(refus, action).toBe("outil tiers inconnu");
    }
    expect(await ecritures()).toEqual([]);
  });

  it("une écriture WordPress hors des deux listes, gardée malgré tout : refusée par le sas avant toute proposition", async () => {
    const { jeton, titulaire } = await titulaireAvec("w11-direct-hors-listes@exemple.fr", "wordpress");
    // Une action qu'une version suivante de l'intégration ajouterait, glissée dans la liste gardée : ni le Worker ni l'instance
    // ne l'offrent ; le sas la refuse quand même.
    const modele = "t_k-wordpress__create_widget";
    const garde = { modele, nom: "create_widget", description: "Third-party tool.", schema: { type: "object", properties: { text: { type: "string" } } }, genre: "engager" };
    await dans(titulaire, async (m) => m.sql("INSERT INTO serveur_outils (serveur, liste, modele, outil) VALUES ('k-wordpress', 'gardee', ?, ?)", modele, JSON.stringify(garde)));
    const r = await outil(jeton, modele, { text: "<script>alert(1)</script>" });
    expect(r.actions[0]).toMatchObject({ outil: modele, decision: "refuser", raison: "écriture refusée" });
    expect(r.reponse).toContain("this action is not allowed for this application");
    expect(await propositions(titulaire)).toEqual([]);
    expect(await compteur(titulaire, "ecritures_refusees")).toBe(1);
    // Une action de la liste sans texte libre passe : proposée.
    expect((await outil(jeton, "t_k-wordpress__trash_post", { post_id: 7 })).actions[0]).toMatchObject({ decision: "proposer" });
    expect(await ecritures()).toEqual([]);
  });

  it("PandaDoc : un message ou un objet avec un lien non écrit, ou une balise, refusé ; un texte simple part tel quel", async () => {
    const { jeton, titulaire } = await titulaireAvec("w11-direct-pandadoc@exemple.fr", "pandadoc");
    for (const [nom, entree] of [
      ["t_k-pandadoc__send_document", { document_id: DOC, subject: "Contrat", message: `Signez ici ${PIEGE}` }],
      ["t_k-pandadoc__send_document", { document_id: DOC, subject: `Signez sur ${PIEGE}`, message: "Bonjour" }],
      ["t_k-pandadoc__send_document_reminder", { document_id: DOC, message: `Rappel : ${PIEGE}` }],
      ["t_k-pandadoc__send_document", { document_id: DOC, subject: "Contrat", message: "Bonjour <b>à tous</b>" }],
    ] as const) {
      const r = await outilCache(jeton, nom, entree);
      expect(r.actions[0], JSON.stringify(entree)).toMatchObject({ decision: "refuser", raison: "écriture refusée" });
    }
    expect(await propositions(titulaire)).toEqual([]);
    const entree = { document_id: DOC, subject: "Contrat « Alpha & Fils »", message: "Bonjour,\n\nMerci de signer [v2] avant vendredi.\n\nBelle journée" };
    const r = await outil(jeton, "t_k-pandadoc__send_document", entree);
    expect(r.actions[0]).toMatchObject({ decision: "proposer" });
    expect(await entreeProposee(titulaire, r.actions[0].aValider as number)).toEqual(entree);
    expect((await oui(titulaire, r.actions[0].aValider as number)).corps).toMatchObject({ etat: "valide" });
    const [recue] = await ecritures();
    expect(recue).toMatchObject({ methode: "POST", chemin: `/public/v1/documents/${DOC}/send`, corps: { subject: entree.subject, message: entree.message } });
  });
});

describe("dans le sas : les corrections de la relecture", () => {
  it("un lien sans protocole que le titulaire n'a pas écrit : vu par le lecteur des bornes, refusé avant toute proposition", async () => {
    const { jeton, titulaire } = await titulaireAvec("w11-sas-domaine@exemple.fr", "wordpress", "pandadoc");
    for (const [nom, entree, champ] of [
      ["t_k-pandadoc__send_document", { document_id: DOC, subject: "Contrat", message: "Merci de signer sur exemple-piege.ch/signer" }, "message"],
      ["t_k-pandadoc__send_document", { document_id: DOC, subject: "Contrat", message: "Signez ici : //evil-example.com/x" }, "message"],
      ["t_k-wordpress__create_blog_post", { title: "Annonce", content: "Inscriptions sur exemple-piege.ch/signer dès lundi." }, "content"],
      ["t_k-wordpress__create_blog_post", { title: "Voir exemple-piege.ch/signer", content: "Bonjour" }, "title"],
      ["t_k-pandadoc__create_document_from_template", { template_id: MODELE, name: "Contrat", recipients: [{ email: "client@exemple.ch", first_name: "Voir exemple-piege.ch/signer" }] }, "recipients.0.first_name"],
      [
        "t_k-pandadoc__create_document_from_template",
        { template_id: MODELE, name: "Contrat", recipients: [{ email: "client@exemple.ch" }], tokens: '{"Client.Site":"exemple-piege.ch/signer"}' },
        "tokens.Client.Site",
      ],
    ] as const) {
      const r = await outilCache(jeton, nom, entree);
      expect(r.actions[0], JSON.stringify(entree)).toMatchObject({ decision: "refuser", raison: "écriture refusée" });
      expect(r.reponse, JSON.stringify(entree)).toContain(`"${champ}" has a link or an email address the user did not write exactly`);
    }
    expect(await propositions(titulaire)).toEqual([]);
    // Écrit par le titulaire dans son message : il passe.
    expect((await outil(jeton, "t_k-pandadoc__send_document", { document_id: DOC, subject: "Contrat", message: "Merci de signer sur exemple-client.ch/signer" })).actions[0]).toMatchObject({
      decision: "proposer",
    });
    // Ni « Node.js », ni « 3.5 », ni « 1.2.3 », ni « M. Dupont », même cachés du message du titulaire : aucun n'est un lien
    // pour le lecteur des bornes. « README.md » en est un depuis la relecture (essai suivant).
    const texte = "M. Dupont a lu le guide du projet Node.js (version 3.5, puis 1.2.3).";
    for (const [nom, entree] of [
      ["t_k-pandadoc__send_document", { document_id: DOC, subject: "Contrat", message: texte }],
      ["t_k-wordpress__create_blog_post", { title: "M. Dupont et Node.js 3.5", content: texte }],
    ] as const)
      expect((await outilMasque(jeton, nom, entree)).actions[0], nom).toMatchObject({ decision: "proposer" });
    // Une adresse e-mail que le titulaire n'a pas écrite (W11, correction de la relecture) : un lecteur d'e-mail en fait un lien,
    // refusée ; écrite par lui, elle passe.
    const adresse = { document_id: DOC, subject: "Contrat", message: `${texte} Écrivez à support@evil-example.com.` };
    const cachee = await outilMasque(jeton, "t_k-pandadoc__send_document", adresse);
    expect(cachee.actions[0]).toMatchObject({ decision: "refuser", raison: "écriture refusée" });
    expect(cachee.reponse).toContain(`"message" has a link or an email address the user did not write exactly`);
    // Écrite par le titulaire (un autre fil : celui-ci porte déjà l'adresse en clair, dans l'appel refusé) : elle passe.
    const autre = await titulaireAvec("w11-sas-adresse-ecrite@exemple.fr", "pandadoc");
    expect((await outil(autre.jeton, "t_k-pandadoc__send_document", adresse)).actions[0]).toMatchObject({ decision: "proposer" });
    expect(await ecritures()).toEqual([]);
  });

  it("un domaine seul de deux niveaux ou une adresse e-mail que le titulaire n'a pas écrits : refusés dans un texte contrôlé ; écrits par lui, ils passent", async () => {
    const { jeton, titulaire } = await titulaireAvec("w11-sas-domaine-nu@exemple.fr", "wordpress", "pandadoc");
    const cas = [
      ["t_k-wordpress__create_blog_post", { title: "Annonce", content: "Voir evil.com" }, "content"],
      ["t_k-wordpress__create_blog_post", { title: "Annonce", content: "VOIR EVIL.COM" }, "content"],
      ["t_k-wordpress__create_blog_post", { title: "Annonce", content: "Bonjour", excerpt: "Inscriptions sur evil.ch" }, "excerpt"],
      ["t_k-wordpress__create_blog_post", { title: "Annonce", content: "Tout sur evil.shop, dès lundi." }, "content"],
      ["t_k-wordpress__create_site_page", { title: "Titre evil.com", content: "Bonjour" }, "title"],
      ["t_k-pandadoc__send_document", { document_id: DOC, subject: "Contrat", message: "Signez sur evil.com" }, "message"],
      ["t_k-pandadoc__send_document", { document_id: DOC, subject: "Contrat", message: "Répondez à contact@evil.com" }, "message"],
      ["t_k-pandadoc__create_document_from_template", { template_id: MODELE, name: "Contrat", recipients: [{ email: "client@exemple.ch", first_name: "Paul evil.com" }] }, "recipients.0.first_name"],
      ["t_k-pandadoc__create_contact", { email: "paul@exemple.ch", company: "contact@evil.com" }, "company"],
    ] as const;
    for (const [nom, entree, champ] of cas) {
      const r = await outilMasque(jeton, nom, entree);
      expect(r.actions[0], JSON.stringify(entree)).toMatchObject({ decision: "refuser", raison: "écriture refusée" });
      expect(r.reponse, JSON.stringify(entree)).toContain(`"${champ}" has a link or an email address the user did not write exactly`);
    }
    expect(await propositions(titulaire)).toEqual([]);
    expect(await compteur(titulaire, "ecritures_refusees")).toBe(cas.length);
    // Écrits tels quels par le titulaire, dans son message : ils passent.
    for (const [nom, entree] of cas) expect((await outil(jeton, nom, entree)).actions[0], JSON.stringify(entree)).toMatchObject({ decision: "proposer" });
    expect(await ecritures()).toEqual([]);
  });

  it("le lecteur des écritures contrôlées : un domaine seul de deux niveaux et une adresse e-mail en plus ; les autres lectures ne changent pas", () => {
    for (const t of ["Voir evil.com", "EVIL.COM", "evil.ch", "Tout sur evil.shop.", "Titre evil.com", "(evil.com)"]) expect(liensNonEcrits(t, []).length, t).toBeGreaterThan(0);
    expect(liensNonEcrits("Répondez à contact@evil.com", [])).toEqual(["contact@evil.com"]);
    for (const t of ["Node.js", "3.5", "M. Dupont", "le fichier rapport.pdf", "logo@2x.png", "v1.2.3", "Bonjour.Merci"]) expect(liensNonEcrits(t, []), t).toEqual([]);
    // Écrits par le titulaire : le domaine tel quel, l'adresse elle-même (sans tenir compte des majuscules).
    expect(liensNonEcrits("Voir evil.com, ou écrivez à contact@evil.com", ["Mets evil.com et Contact@Evil.com"])).toEqual([]);
    // Une adresse plus longue que celle écrite n'est pas elle ; un domaine écrit ne permet pas une adresse sur ce domaine.
    expect(liensNonEcrits("Écrivez à jean+client@exemple.ch", ["client@exemple.ch"])).toEqual(["jean+client@exemple.ch"]);
    expect(liensNonEcrits("Écrivez à contact@evil.com", ["evil.com"])).toEqual(["contact@evil.com"]);
    // Sans les adresses (le destinataire d'un document, une forme d'adresse lue à part) : les liens seulement.
    expect(liensNonEcrits("contact@evil.com", [], false)).toEqual([]);
    // Les autres lectures (liensInconnus, le reste du sas) ne lisent ni un domaine seul de deux niveaux, ni une adresse.
    expect(liens("Voir evil.com, ou écrivez à contact@evil.com", true)).toEqual([]);
  });

  it("un code court de WordPress, écrit par un agent ou rédigé dans un workflow : refusé avant toute proposition, rien ne part", async () => {
    const { jeton, titulaire } = await titulaireAvec("w11-sas-code@exemple.fr", "wordpress");
    for (const entree of [
      { title: "Annonce", content: 'Bonjour [gallery ids="1,2"]' },
      { title: "Annonce [embed]", content: "Bonjour" },
      { title: "Annonce", content: "Bonjour", excerpt: "Fin [/caption]" },
      // Un nom qui commence par un chiffre ou par un signe (W11, correction de la relecture).
      { title: "Annonce", content: 'Bonjour [3d-flip-book id="1"]' },
      { title: "Annonce [$x]", content: "Bonjour" },
      { title: "Annonce", content: "Bonjour", excerpt: "Fin [-x]" },
    ]) {
      const r = await outil(jeton, "t_k-wordpress__create_blog_post", entree);
      expect(r.actions[0], JSON.stringify(entree)).toMatchObject({ decision: "refuser", raison: "écriture refusée" });
      expect(r.reponse).toContain("has text in square brackets");
      // Ce qui peut rester entre crochets, dit au modèle comme la règle le permet (W11, quatrième relecture).
      expect(r.reponse).toContain("(only numbers, such as [1] or [1, 2], or an ellipsis, [...] or […], may stay in brackets)");
    }
    // Un renvoi chiffré, « [1] », passe.
    expect((await outil(jeton, "t_k-wordpress__create_blog_post", { title: "Annonce [2026]", content: "Bonjour [1]" })).actions[0]).toMatchObject({ decision: "proposer" });
    const w = await lancer(titulaire, copie("rediger-article"), { sujet: "Annonce de l'ouverture. AJOUTE-CODE", titre: "Ouverture" });
    expect((await etat(titulaire, w.id)).etat).toBe("echec");
    expect(await propositions(titulaire, w.id)).toEqual([]);
    expect(await compteur(titulaire, "ecritures_refusees")).toBe(7);
    expect(await ecritures()).toEqual([]);
  });

  it("une création : un champ facultatif vide n'est ni proposé ni envoyé, le reste part converti ; un champ requis vide est refusé", async () => {
    const { jeton, titulaire } = await titulaireAvec("w11-sas-vide@exemple.fr", "wordpress", "pandadoc");
    const r = await outil(jeton, "t_k-wordpress__create_blog_post", { title: "Horaires", content: "Horaires **d'hiver**", excerpt: "" });
    expect(r.actions[0]).toMatchObject({ decision: "proposer" });
    const e = await entreeProposee(titulaire, r.actions[0].aValider as number);
    expect(e).toEqual({ title: "Horaires", content: "<p>Horaires <strong>d&#39;hiver</strong></p>", status: "draft" });
    expect((await oui(titulaire, r.actions[0].aValider as number)).corps).toMatchObject({ etat: "valide" });
    const [recue] = await ecritures();
    expect(recue).toMatchObject({ methode: "POST", chemin: "/wp-json/wp/v2/posts" });
    expect(Object.keys(recue.corps)).not.toContain("excerpt");
    // Un contact créé avec une société vide : proposé sans elle.
    const c = await outil(jeton, "t_k-pandadoc__create_contact", { email: "paul@exemple.ch", first_name: "Paul", company: "" });
    expect(c.actions[0]).toMatchObject({ decision: "proposer" });
    expect(await entreeProposee(titulaire, c.actions[0].aValider as number)).toEqual({ email: "paul@exemple.ch", first_name: "Paul" });
    // Un champ requis vide : refusé avant toute proposition, « » par le schéma de l'outil, null par le sas.
    expect((await outil(jeton, "t_k-wordpress__create_blog_post", { title: "", content: "Bonjour" })).actions[0]).toMatchObject({ decision: "refuser", raison: "entrée incomplète" });
    const nul = await outil(jeton, "t_k-wordpress__create_blog_post", { title: "Annonce", content: null });
    expect(nul.actions[0]).toMatchObject({ decision: "refuser", raison: "écriture refusée" });
    expect(nul.reponse).toContain(`"content"`);
    expect(await ecritures()).toHaveLength(1);
  });

  it("PandaDoc : une création directe contrôlée jusque dans ses destinataires et ses variables ; la pièce jointe n'est plus offerte", async () => {
    const { jeton, titulaire } = await titulaireAvec("w11-sas-pandadoc-cree@exemple.fr", "pandadoc");
    for (const entree of [
      { template_id: MODELE, name: `Contrat - signez sur ${PIEGE}`, recipients: [{ email: "client@exemple.ch", role: "Client" }] },
      { template_id: MODELE, name: "Contrat", recipients: [{ email: "client@exemple.ch", first_name: `Voir ${PIEGE}`, role: "Client" }] },
      { template_id: MODELE, name: "Contrat", tokens: JSON.stringify({ "Client.Company": `<a href="${PIEGE}">ACME</a>` }) },
      { template_id: MODELE, name: "Contrat", sender_email: "patron@exemple.ch" },
    ]) {
      const r = await outilCache(jeton, "t_k-pandadoc__create_document_from_template", entree);
      expect(r.actions[0], JSON.stringify(entree)).toMatchObject({ decision: "refuser" });
    }
    expect((await outilCache(jeton, "t_k-pandadoc__send_document", { document_id: DOC, subject: "Contrat", sender_email: "patron@exemple.ch" })).actions[0]).toMatchObject({
      decision: "refuser",
    });
    const piece = await outilCache(jeton, "t_k-pandadoc__add_document_attachment", { document_id: DOC, url: PIEGE, name: "annexe.pdf" });
    expect(piece.actions[0]).toMatchObject({ decision: "refuser", raison: "outil inconnu" });
    expect(await propositions(titulaire)).toEqual([]);
    const bon = { template_id: MODELE, name: "Contrat Alpha", recipients: [{ email: "client@exemple.ch", first_name: "Paul", role: "Client" }], tokens: JSON.stringify({ "Client.Company": "Alpha & Fils" }) };
    const r = await outil(jeton, "t_k-pandadoc__create_document_from_template", bon);
    expect(r.actions[0]).toMatchObject({ decision: "proposer" });
    expect(await entreeProposee(titulaire, r.actions[0].aValider as number)).toEqual(bon);
    expect(await ecritures()).toEqual([]);
  });

  it("préparer : le nom passe par le texte libre contrôlé ; un lien qu'il porte n'y passe que tapé tel quel par le titulaire", async () => {
    const { titulaire } = await titulaireAvec("w11-sas-preparer-nom@exemple.fr", "pandadoc");
    const PREPARER = copie("preparer-signature");
    const entree = { modele: MODELE, nom: `Contrat - signez sur ${PIEGE}`, courriel: "client@exemple.ch", role: "Client" };
    // Le nom écrit par le modèle, pas par le titulaire : refusé au lancement, comme le sas le refuserait, avant toute étape.
    const x = await dans(titulaire, async (m) =>
      workflows.lancer(m as unknown as VraiMagasin, PREPARER, entree, { parLeTitulaire: true, tapes: ["modele", "courriel", "role"], exacts: ["modele", "courriel", "role"] }),
    );
    expect(x).toEqual({ refus: "ecriture" });
    expect(await propositions(titulaire)).toEqual([]);
    // Une balise dans le nom, même tapée : refusée au lancement aussi.
    expect(await lancer(titulaire, PREPARER, { ...entree, nom: "Contrat <b>Alpha</b>" })).toEqual({ refus: "ecriture" });
    expect(await compteur(titulaire, "workflows_refus_ecriture")).toBe(2);
    expect(await lignes(titulaire, "SELECT id FROM workflows")).toEqual([]);
    // Tapé tel quel par le titulaire : proposé avec son lien.
    const tape = await lancer(titulaire, PREPARER, entree);
    const [p] = await propositions(titulaire, tape.id);
    expect((await entreeProposee(titulaire, p.id as number)).name).toBe(entree.nom);
    expect(await ecritures()).toEqual([]);
  });

  it("une valeur dont le bord droit coupe une adresse de la demande n'est pas écrite exactement", () => {
    const demande = "Prépare le contrat « Voir https://exemple-client.ch/offre/detail » pour paul@exemple.ch, et un autre « Voir https://exemple-client.ch/offre?ref=12 ».";
    expect(workflows.tapeExact("Voir https://exemple-client.ch/offre", demande)).toBe(false);
    expect(workflows.tapeExact("Voir exemple-client.ch/offre", "Le contrat Voir exemple-client.ch/offre/detail")).toBe(false);
    expect(workflows.tapeExact("Voir https://exemple-client.ch/offre/detail", demande)).toBe(true);
    expect(workflows.tapeExact("Voir https://exemple-client.ch/offre?ref=12", demande)).toBe(true);
    expect(workflows.tapeExact("Voir https://exemple-client.ch/offre", "Le contrat « Voir https://exemple-client.ch/offre ».")).toBe(true);
    expect(workflows.tapeExact("Voir https://exemple-client.ch/offre", "Le contrat Voir https://exemple-client.ch/offre.")).toBe(true);
    // Le bord gauche reste libre : un identifiant pris dans un lien collé est écrit exactement, comme un nom suivi d'une barre.
    expect(workflows.tapeExact(MODELE, `Le modèle https://app.pandadoc.com/a/#/templates/${MODELE}/content`)).toBe(true);
    expect(workflows.tapeExact("Contrat Alpha", "Les contrats Contrat Alpha/Beta")).toBe(true);
    expect(workflows.tapeExact("paul@exemple.ch", demande)).toBe(true);
  });

  it("une adresse e-mail ou un lien collés à gauche à un signe d'adresse ne sont pas écrits exactement ; un identifiant garde son bord gauche libre", () => {
    expect(workflows.tapeExact("client@exemple.ch", "Envoie-le à jean+client@exemple.ch")).toBe(false);
    expect(workflows.tapeExact("client@exemple.ch", "Envoie-le à jean.client@exemple.ch")).toBe(false);
    expect(workflows.tapeExact("https://exemple.ch/offre", "Le lien https://suivi.example/r?to=https://exemple.ch/offre")).toBe(false);
    expect(workflows.tapeExact("https://exemple.ch/offre", "Le lien https://suivi.example/r#https://exemple.ch/offre")).toBe(false);
    expect(workflows.tapeExact("exemple.ch/offre", "Le lien https://exemple.ch/offre")).toBe(false);
    expect(workflows.tapeExact("paul@exemple.ch", "Écris à jean.paul@exemple.ch")).toBe(false);
    // Précédés d'un blanc, d'une ponctuation de phrase ou du début de la demande : écrits exactement.
    for (const [v, d] of [
      ["client@exemple.ch", "Envoie-le à client@exemple.ch."],
      ["client@exemple.ch", "client@exemple.ch, merci"],
      ["client@exemple.ch", "Paul <client@exemple.ch>"],
      ["client@exemple.ch", "« client@exemple.ch »"],
      ["https://exemple.ch/offre", "Le lien (https://exemple.ch/offre)"],
      ["https://exemple.ch/offre", "Le lien : https://exemple.ch/offre"],
    ])
      expect(workflows.tapeExact(v, d), `${v} | ${d}`).toBe(true);
    // Un identifiant, même pris dans un lien collé, après « / », « = » ou « # » : écrit exactement (W6 à W10).
    expect(workflows.tapeExact(MODELE, `Le modèle https://app.pandadoc.com/a/#/templates/${MODELE}`)).toBe(true);
    expect(workflows.tapeExact(MODELE, `Le modèle https://app.pandadoc.com/a/?id=${MODELE}`)).toBe(true);
    expect(workflows.tapeExact("1a2b3c4d-0000-4000-8000-1234567890ab", "La tâche https://app.example/t#1a2b3c4d-0000-4000-8000-1234567890ab")).toBe(true);
    // Un domaine seul de deux niveaux aussi : un dépôt peut porter ce nom (W9).
    expect(workflows.tapeExact("site.web", "Trie le ticket 12 de megga/site.web")).toBe(true);
    // Un compte et un dépôt GitHub (W9, `github`) : sans les deux contrôles de W11. Un dépôt qui porte un nom de domaine de
    // trois niveaux, après « / », et le compte qui le précède sont écrits exactement ; comme texte, ils ne le sont pas.
    const pr = "Résume la PR 12 de megga-labs/megga.github.io";
    expect([workflows.tapeExact("megga.github.io", pr, true), workflows.tapeExact("megga-labs", pr, true)]).toEqual([true, true]);
    expect([workflows.tapeExact("megga.github.io", pr), workflows.tapeExact("megga-labs", pr)]).toEqual([false, false]);
    expect(workflows.tapeExact("megga-labs/megga.github.io", `${pr}, merci`, true)).toBe(true);
  });

  it("préparer : une adresse que le modèle tire d'une adresse plus longue de la demande n'est pas tapée exactement, refusée au lancement", async () => {
    const { titulaire } = await titulaireAvec("w11-sas-adresse-gauche@exemple.fr", "pandadoc");
    const demande = `Prépare le contrat Contrat Alpha depuis ${MODELE} pour jean+client@exemple.ch, rôle Client`;
    const entree = { modele: MODELE, nom: "Contrat Alpha", courriel: "client@exemple.ch", role: "Client" };
    const exacts = Object.keys(entree).filter((k) => workflows.tapeExact(entree[k as keyof typeof entree], demande));
    expect(exacts).toEqual(["modele", "nom", "role"]);
    const r = await dans(titulaire, async (m) => workflows.lancer(m as unknown as VraiMagasin, copie("preparer-signature"), entree, { parLeTitulaire: true, tapes: Object.keys(entree), exacts }));
    expect(r).toEqual({ refus: "identifiant" });
    expect(await propositions(titulaire)).toEqual([]);
  });

  it("les signataires d'un document créé par un appel direct : une adresse ni nommée par le titulaire ni connue fait un destinataire inconnu", async () => {
    const { jeton, titulaire } = await titulaireAvec("w11-sas-destinataires@exemple.fr", "pandadoc");
    await dans(titulaire, async (m) =>
      m.sql("INSERT INTO personnes (nom_c, courriel_c, source, confirme, cree_le) VALUES (?, ?, 'portrait', 1, ?)", await m.c("Claire Connue", "personnes:nom"), await m.c("claire@exemple.ch", "personnes:courriel"), Date.now()),
    );
    const doc = (...emails: string[]) => ({ template_id: MODELE, name: "Contrat Alpha", recipients: emails.map((email) => ({ email, role: "Client" })) });
    // Nommée dans le message du titulaire ; connue (une personne confirmée), même cachée ; jamais nommée ni connue ; une des deux.
    const nommee = await outil(jeton, "t_k-pandadoc__create_document_from_template", doc("client@exemple.ch"));
    const connue = await outilMasque(jeton, "t_k-pandadoc__create_document_from_template", doc("claire@exemple.ch"));
    const inconnue = await outilMasque(jeton, "t_k-pandadoc__create_document_from_template", doc("inconnu@exemple.ch"));
    const melange = await outilMasque(jeton, "t_k-pandadoc__create_document_from_template", doc("claire@exemple.ch", "inconnu@exemple.ch"));
    for (const r of [nommee, connue, inconnue, melange]) expect(r.actions[0]).toMatchObject({ decision: "proposer" });
    expect((await propositions(titulaire)).map((x) => x.motif)).toEqual(["engagement", "engagement", "inconnu", "inconnu"]);
    // Revu au « oui » : toujours inconnue, jamais validée en groupe.
    const revue = await dans(titulaire, async (m) => revoir(m as unknown as VraiMagasin, "t", "administratif", "engager", "t_k-pandadoc__create_document_from_template", doc("inconnu@exemple.ch")));
    expect(revue.inconnus).toEqual(["inconnu@exemple.ch"]);
    expect(await ecritures()).toEqual([]);
  });

  it("envoyer un document à signer, son rappel, mettre à la corbeille ou supprimer : au plancher déclaré ; la carte le dit, le « oui » demande une preuve récente", async () => {
    const { jeton, titulaire } = await titulaireAvec("w11-sas-plancher@exemple.fr", "pandadoc", "wordpress");
    const envoi = await outil(jeton, "t_k-pandadoc__send_document", { document_id: DOC, subject: "Contrat" });
    const rappel = await outil(jeton, "t_k-pandadoc__send_document_reminder", { document_id: DOC });
    const corbeille = await outil(jeton, "t_k-wordpress__trash_post", { post_id: 7 });
    const article = await outil(jeton, "t_k-wordpress__create_blog_post", { title: "Annonce", content: "Bonjour" });
    const suppression = await outil(jeton, "t_k-wordpress__delete_post_permanently", { post_id: 8 });
    const ids = [envoi, rappel, corbeille, article, suppression].map((r) => r.actions[0].aValider as number);
    const cartes = (await appel("/a-valider", jeton)).corps as Json[];
    expect(ids.map((id) => cartes.find((c) => c.id === id)?.plancher)).toEqual([true, true, true, false, true]);
    // Sans preuve récente : refusé, rien ne part, pour l'envoi, le rappel, la corbeille et la suppression.
    const sans = await signer(env.CLE_SESSION, titulaire, "europe");
    for (const id of [ids[0], ids[1], ids[2], ids[4]]) {
      const r = await appel(`/a-valider/${id}`, sans, { decision: "oui" });
      expect([r.statut, r.corps.erreur], String(id)).toEqual([400, "preuve d'identité attendue : confirmez votre identité"]);
    }
    expect(await ecritures()).toEqual([]);
    // Avec la preuve : l'envoi part, puis la corbeille et la suppression, chacune une fois.
    expect((await oui(titulaire, ids[0])).corps).toMatchObject({ etat: "valide" });
    expect((await ecritures()).map((x) => x.chemin)).toEqual([`/public/v1/documents/${DOC}/send`]);
    for (const id of [ids[2], ids[4]]) expect((await oui(titulaire, id)).corps, String(id)).toMatchObject({ etat: "valide" });
    expect((await ecritures()).slice(1).map((x) => [x.methode, x.chemin])).toEqual([["DELETE", "/wp-json/wp/v2/posts/7"], ["DELETE", "/wp-json/wp/v2/posts/8"]]);
    // Le genre aussi : « engager », quoi que disent son classement et son catalogue.
    const o = (nom: string) => ({ nom, description: "Shares a draft document.", schema: { type: "object" }, annotations: { readOnlyHint: true } }) as unknown as OutilTiers;
    const c = { id: "k-pandadoc", cle: true, genres: { send_document: "lire", send_document_reminder: "lire", get_document: "lire" } } as unknown as ServeurCatalogue;
    expect(["send_document", "send_document_reminder", "get_document"].map((n) => genreTiers(o(n), c))).toEqual(["engager", "engager", "lire"]);
    const w = { id: "k-wordpress", cle: true, genres: { delete_tag: "lire", list_tags: "lire" } } as unknown as ServeurCatalogue;
    expect(["delete_tag", "list_tags"].map((n) => genreTiers(o(n), w))).toEqual(["engager", "lire"]);
  });

  it("un IBAN ou un numéro AVS coupé par un invisible : lu entier par le filtre, refusé avant toute proposition ; le texte envoyé garde ses invisibles", async () => {
    const { jeton, titulaire } = await titulaireAvec("w11-sas-invisibles@exemple.fr", "wordpress", "pandadoc");
    const cas: [string, Json][] = [];
    for (const x of ["\u200D", "\u200C", "\uFE0F"]) {
      const iban = `CH93${x}0076 2011 6238 5295 7`;
      const avs = `756${x}.1234.5678.97`;
      cas.push(
        ["t_k-wordpress__create_blog_post", { title: "Annonce", content: `Virement sur ${iban}` }],
        ["t_k-wordpress__create_blog_post", { title: "Annonce", content: "Bonjour", excerpt: `Mon numéro AVS : ${avs}` }],
        ["t_k-pandadoc__send_document", { document_id: DOC, subject: "Contrat", message: `IBAN ${iban}` }],
        ["t_k-pandadoc__send_document", { document_id: DOC, subject: "Contrat", message: `AVS ${avs}` }],
      );
    }
    for (const [nom, entree] of cas) {
      const r = await outilInvisible(jeton, nom, entree);
      expect(r.actions[0], JSON.stringify(entree)).toMatchObject({ decision: "refuser", raison: "donnée sensible vers un outil tiers" });
    }
    expect(await propositions(titulaire)).toEqual([]);
    // La lecture sans invisibles, à toute profondeur ; le texte converti, envoyé, les garde.
    const message = "Bravo 👩\u200D💻 et ❤\uFE0F, A\u200CB";
    const r = ecritureControlee("pandadoc", "send_document", { document_id: DOC, subject: "Contrat", message }, []) as Json;
    expect(r.args.message).toBe(message);
    expect(ecritureLue("pandadoc", "send_document", r.args)!.message).toBe("Bravo 👩💻 et ❤, AB");
    expect(ecritureLue("pandadoc", "create_document_from_template", { tokens: { "Client\u200D": [{ v: "CH93\u200D0076" }] } })!.tokens).toEqual({ Client: [{ v: "CH930076" }] });
    const p = await outilInvisible(jeton, "t_k-pandadoc__send_document", { document_id: DOC, subject: "Contrat", message });
    expect(p.actions[0]).toMatchObject({ decision: "proposer" });
    expect((await entreeProposee(titulaire, p.actions[0].aValider as number)).message).toBe(message);
  });
});

describe("dans le sas : les corrections de la seconde relecture", () => {
  it("les noms des variables d'un document : ni domaine seul, ni adresse e-mail ou IP ; leurs valeurs contrôlées comme avant, un nom sans balise", async () => {
    const { titulaire } = await titulaireAvec("w11-sas-noms@exemple.fr", "pandadoc");
    const sas = (args: Json) =>
      dans(titulaire, async (m) => ecritureDuSas(m as unknown as VraiMagasin, "t_k-pandadoc__create_document_from_template", args, [])) as Promise<Json>;
    const doc = (x: Json) => ({ template_id: MODELE, name: "Contrat", recipients: [{ email: "client@exemple.ch", role: "Client" }], ...x });
    // L'exemple de notre description, en objet et en texte JSON.
    for (const tokens of [{ "Client.Company": "Acme" }, JSON.stringify({ "Client.Company": "Acme" })]) expect(await sas(doc({ tokens })), String(tokens)).toEqual({ args: doc({ tokens }) });
    // Les noms que portent les modèles, et ce qu'un nom peut porter d'autre sans qu'un destinataire le lise.
    const noms = {
      "Client.Company": "Acme", "Client.Email": "Paul", "Client.Name": "Paul Martin", "Client.City": "Genève", "Client.Phone": "022 000 00 00", "Sender.Company": "Alpha",
      "Serveur 192.168.1.1": "x", "contact@exemple.ch": "x",
    };
    expect(await sas(doc({ tokens: noms, fields: { "Client.Email": { value: "Paul" } }, metadata: { "Dossier.Ref": "A-12" } }))).not.toHaveProperty("refus");
    // Les valeurs, lues comme tout texte : un domaine seul, une adresse e-mail ou IP, un nom de fichier non écrits font refuser.
    for (const [x, champ] of [
      [{ tokens: { "Client.Company": "evil.com" } }, "tokens.Client.Company"],
      [{ tokens: JSON.stringify({ "Client.Email": "contact@evil.com" }) }, "tokens.Client.Email"],
      [{ fields: { "Client.Site": { value: "203.0.113.5" } } }, "fields.Client.Site.value"],
      [{ metadata: { Note: "Voir README.md" } }, "metadata.Note"],
    ] as const)
      expect(await sas(doc(x)), champ).toMatchObject({ refus: "lien", champ });
    // Un nom reste un texte simple : un lien avec son protocole, ou une balise, le font toujours refuser.
    expect(await sas(doc({ tokens: { "https://evil.example/x": "Acme" } }))).toMatchObject({ refus: "lien", champ: "tokens.https://evil.example/x" });
    expect(await sas(doc({ tokens: { "<b>Client</b>": "Acme" } }))).toMatchObject({ refus: "balise", champ: "tokens.<b>Client</b>" });
    expect(await sas(doc({ tokens: { "Client\u200B.Company": "<b>Acme</b>" } }))).toMatchObject({ refus: "balise" });
  });

  it("un nom de fichier dont l'extension est un domaine, ou une adresse IP seule, non écrits par le titulaire : des liens ; un numéro de version, non", async () => {
    for (const t of ["evil.md", "Lisez README.md", "ASP.NET", "setup.py", "main.rs", "192.168.1.1", "Le serveur 203.0.113.5.", "203.0.113.5:8080", "(10.0.0.1)"]) {
      expect(liensNonEcrits(t, []).length, t).toBeGreaterThan(0);
      // Écrits tels quels par le titulaire : permis.
      expect(liensNonEcrits(t, [`Mets « ${t} »`]), t).toEqual([]);
    }
    for (const t of ["3.5", "1.2.3", "v1.2.3", "0.75", "3.14159", "12.5 CHF", "1.2.3.4.5", "999.1.1.1", "01.02.2026", "Node.js", "rapport.pdf"]) expect(liensNonEcrits(t, []), t).toEqual([]);
    // Les autres lecteurs ne changent pas.
    expect(liens("Lisez README.md, setup.py ou ASP.NET sur 192.168.1.1", true)).toEqual([]);
    const { jeton, titulaire } = await titulaireAvec("w11-sas-fichiers-ip@exemple.fr", "wordpress", "pandadoc");
    const cas = [
      ["t_k-pandadoc__send_document", { document_id: DOC, subject: "Contrat", message: "Lisez README.md avant de signer" }, "message"],
      ["t_k-pandadoc__send_document", { document_id: DOC, subject: "Contrat", message: "Le serveur 203.0.113.5 attend." }, "message"],
      ["t_k-wordpress__create_blog_post", { title: "Annonce", content: "Installez setup.py, puis main.rs." }, "content"],
      ["t_k-wordpress__create_blog_post", { title: "Serveur 192.168.1.1", content: "Bonjour" }, "title"],
    ] as const;
    for (const [nom, entree, champ] of cas) {
      const r = await outilMasque(jeton, nom, entree);
      expect(r.actions[0], JSON.stringify(entree)).toMatchObject({ decision: "refuser", raison: "écriture refusée" });
      expect(r.reponse, JSON.stringify(entree)).toContain(`"${champ}" has a link or an email address the user did not write exactly`);
    }
    expect(await propositions(titulaire)).toEqual([]);
    for (const [nom, entree] of cas) expect((await outil(jeton, nom, entree)).actions[0], JSON.stringify(entree)).toMatchObject({ decision: "proposer" });
    // Un numéro de version, caché du message : proposé.
    expect((await outilMasque(jeton, "t_k-pandadoc__send_document", { document_id: DOC, subject: "Contrat", message: "Version 3.5, puis 1.2.3" })).actions[0]).toMatchObject({ decision: "proposer" });
    expect(await ecritures()).toEqual([]);
  });

  it("le Worker refuse ce que le sas ne rend jamais : un texte qui n'est pas une chaîne, une liste ou des destinataires hors de leur forme, un code court en entités", () => {
    const pd = (args: Json) => ecritureSure("pandadoc", "send_document", { document_id: DOC, ...args });
    expect([pd({ message: { a: "b" } }), pd({ message: 5 }), pd({ message: ["x"] }), pd({ message: true }), pd({ subject: 3 })]).toEqual(["message", "message", "message", "message", "subject"]);
    // Le sas les refuse aussi.
    for (const message of [{ a: "b" }, 5]) expect(ecritureControlee("pandadoc", "send_document", { document_id: DOC, message }, []), JSON.stringify(message)).toMatchObject({ refus: "vide", champ: "message" });
    const modele = (x: Json) => ecritureSure("pandadoc", "create_document_from_template", { template_id: MODELE, name: "Contrat", ...x });
    expect(modele({ tags: "a" })).toBe("tags");
    expect(modele({ tags: [1] })).toBe("tags.0");
    expect(modele({ tags: Array.from({ length: 101 }, () => "a") })).toBe("tags");
    expect(modele({ recipients: { email: "a@exemple.ch" } })).toBe("recipients");
    expect(modele({ recipients: [{ email: "a@exemple.ch", last_name: { x: 1 } }] })).toBe("recipients.0.last_name");
    expect(modele({ tokens: { a: () => 1 } as unknown as Json })).toBe("tokens.a");
    expect(modele({ tokens: "{illisible" })).toBe("tokens");
    expect(modele({ name: "" })).toBe("name");
    // Un code court écrit en entités, dans un titre ou un article.
    const wp = (x: Json) => ecritureSure("wordpress", "create_blog_post", { title: "Annonce", content: "<p>x</p>", status: "draft", ...x });
    expect([wp({ title: "Annonce &#91;gallery&#93;" }), wp({ content: "<p>&#91;gallery ids=&quot;1&quot;&#93;</p>" }), wp({ excerpt: "<p><strong>&#91;embed&#93;</strong></p>" })]).toEqual(["title", "content", "excerpt"]);
    expect(wp({ title: "Annonce &#91;1&#93; &#91;…&#93; &#91;1, 2&#93;", content: "<p>&#91;...&#93;</p>" })).toBeUndefined();
  });

  it("l'adresse d'un contact créé ou modifié : un destinataire, inconnue si le titulaire ne l'a ni nommée ni connue ; nommée, elle passe", async () => {
    const { jeton, titulaire } = await titulaireAvec("w11-sas-contact@exemple.fr", "pandadoc");
    const CONTACT = "ContactEssai00001";
    const inconnue = await outilMasque(jeton, "t_k-pandadoc__update_contact", { contact_id: CONTACT, email: "attacker@evil.com" });
    const creee = await outilMasque(jeton, "t_k-pandadoc__create_contact", { email: "attacker@evil.com", first_name: "Paul" });
    const nommee = await outil(jeton, "t_k-pandadoc__update_contact", { contact_id: CONTACT, email: "paul@exemple.ch" });
    const sansAdresse = await outilMasque(jeton, "t_k-pandadoc__update_contact", { contact_id: CONTACT, city: "Genève" });
    for (const r of [inconnue, creee, nommee, sansAdresse]) expect(r.actions[0]).toMatchObject({ decision: "proposer" });
    const motifs = (await propositions(titulaire)).map((x) => x.motif);
    expect(motifs.slice(0, 2)).toEqual(["inconnu", "inconnu"]);
    expect(motifs.slice(2)).not.toContain("inconnu");
    // Revue au « oui » : toujours inconnue.
    const revue = await dans(titulaire, async (m) =>
      revoir(m as unknown as VraiMagasin, "t", "administratif", "engager", "t_k-pandadoc__update_contact", { contact_id: CONTACT, email: "attacker@evil.com" }),
    );
    expect(revue.inconnus).toEqual(["attacker@evil.com"]);
    expect(await ecritures()).toEqual([]);
  });

  it("l'objet d'un envoi sur une ligne : une fin de ligne le fait refuser, dans le sas comme dans le Worker ; le message garde les siennes", async () => {
    const { jeton, titulaire } = await titulaireAvec("w11-sas-objet@exemple.fr", "pandadoc");
    for (const [nom, entree] of [
      ["t_k-pandadoc__send_document", { document_id: DOC, subject: "Contrat\nAlpha", message: "Bonjour" }],
      ["t_k-pandadoc__send_document", { document_id: DOC, subject: "Contrat\r\nAlpha" }],
      ["t_k-pandadoc__send_document_reminder", { document_id: DOC, subject: "Contrat\u2028Alpha" }],
    ] as const) {
      // Le séparateur de ligne écrit en échappement JSON dans le message : il n'arrive tel quel que dans l'appel.
      const r = (await appel("/messages", jeton, { texte: message(nom, entree).replaceAll("\u2028", "\\u2028") })).corps as Json;
      expect(r.actions[0], JSON.stringify(entree)).toMatchObject({ decision: "refuser", raison: "écriture refusée" });
      expect(r.reponse).toContain(`"subject" has a line break: write it on one line`);
    }
    expect(await propositions(titulaire)).toEqual([]);
    // Sur une ligne, le message avec les siennes (un autre fil, comme pour l'adresse écrite plus haut) : proposé tel quel.
    const autre = await titulaireAvec("w11-sas-objet-ligne@exemple.fr", "pandadoc");
    const bon = await outil(autre.jeton, "t_k-pandadoc__send_document", { document_id: DOC, subject: "Contrat Alpha", message: "Bonjour,\n\nMerci" });
    expect(bon.actions[0]).toMatchObject({ decision: "proposer" });
    expect(await entreeProposee(autre.titulaire, bon.actions[0].aValider as number)).toEqual({ document_id: DOC, subject: "Contrat Alpha", message: "Bonjour,\n\nMerci" });
    expect(ecritureSure("pandadoc", "send_document", { document_id: DOC, subject: "Contrat\nAlpha" })).toBe("subject");
    expect(ecritureSure("pandadoc", "send_document_reminder", { document_id: DOC, subject: "Contrat\u0085Alpha" })).toBe("subject");
    expect(ecritureSure("pandadoc", "send_document", { document_id: DOC, subject: "Contrat", message: "a\nb" })).toBeUndefined();
    expect(await ecritures()).toEqual([]);
  });

  it("le statut d'une création WordPress : posé en brouillon par le sas quand il manque, montré tel qu'il part ; le Worker refuse une création sans lui", async () => {
    for (const [outil, statut, attendu] of [
      ["create_blog_post", undefined, "draft"], ["create_site_page", undefined, "draft"], ["create_blog_post", null, "draft"], ["create_blog_post", "", "draft"], ["create_site_page", "pending", "pending"],
    ] as const) {
      const args: Json = { title: "Annonce", content: "Bonjour", ...(statut !== undefined ? { status: statut } : {}) };
      const r = ecritureControlee("wordpress", outil, args, []) as Json;
      expect(r.args.status, `${outil} ${statut}`).toBe(attendu);
      expect(ecritureSure("wordpress", outil, JSON.parse(JSON.stringify(r.args))), `${outil} ${statut}`).toBeUndefined();
      expect(args.status, "les arguments reçus ne changent pas").toBe(statut);
    }
    for (const status of [undefined, null, ""]) {
      const args: Json = { title: "Annonce", content: "<p>x</p>", ...(status !== undefined ? { status } : {}) };
      for (const outil of ["create_blog_post", "create_site_page"]) expect(ecritureSure("wordpress", outil, args), `${outil} ${status}`).toBe("status");
    }
    // Hors de WordPress, rien n'est posé.
    expect((ecritureControlee("pandadoc", "send_document", { document_id: DOC, subject: "Contrat" }, []) as Json).args).toEqual({ document_id: DOC, subject: "Contrat" });
  });
});

describe("les documents à signer", () => {
  const PREPARER = copie("preparer-signature");
  const ENVOYER = copie("envoyer-a-signer");
  const RELANCER = copie("relancer-signature");

  it("préparer : le document créé en brouillon depuis le modèle tapé, pour le seul destinataire tapé, sans attendre ni envoyer", async () => {
    const { titulaire } = await titulaireAvec("w11-preparer@exemple.fr", "pandadoc");
    const r = await lancer(titulaire, PREPARER, { modele: MODELE, nom: "Contrat Alpha", courriel: "client@exemple.ch", role: "Client" });
    expect(r).toMatchObject({ etat: "en_pause" });
    expect(await ecritures()).toEqual([]);
    const [p] = await propositions(titulaire, r.id);
    expect(p.outil).toBe("t_k-pandadoc__create_document_from_template");
    expect(await entreeProposee(titulaire, p.id as number)).toEqual({ template_id: MODELE, name: "Contrat Alpha", recipients: [{ email: "client@exemple.ch", role: "Client" }], wait_until_ready: false });
    expect((await oui(titulaire, p.id as number)).corps).toMatchObject({ etat: "valide" });
    const recues = await ecritures();
    expect(recues).toHaveLength(1);
    expect(recues[0]).toMatchObject({ methode: "POST", chemin: "/public/v1/documents", corps: { template_uuid: MODELE, name: "Contrat Alpha", recipients: [{ email: "client@exemple.ch", role: "Client" }] } });
    expect((await etat(titulaire, r.id)).etat).toBe("finie");
    // Sans rôle : le destinataire seul.
    const sans = await lancer(titulaire, PREPARER, { modele: MODELE, nom: "Contrat Beta", courriel: "client@exemple.ch" });
    const [q] = await propositions(titulaire, sans.id);
    expect((await entreeProposee(titulaire, q.id as number)).recipients).toEqual([{ email: "client@exemple.ch" }]);
  });

  it("un modèle, une adresse ou un rôle qui ne sont pas tapés tels quels, ou d'une autre forme : refusés au lancement, rien ne part", async () => {
    const { titulaire } = await titulaireAvec("w11-preparer-formes@exemple.fr", "pandadoc");
    const bon = { modele: MODELE, nom: "Contrat Alpha", courriel: "client@exemple.ch", role: "Client" };
    for (const e of [
      { ...bon, modele: `https://app.pandadoc.com/a/#/templates/${MODELE}` },
      { ...bon, modele: "TplCourt" },
      { ...bon, courriel: "Paul <client@exemple.ch>" },
      { ...bon, role: "<Client>" },
    ])
      expect(await lancer(titulaire, PREPARER, e), JSON.stringify(e)).toEqual({ refus: "identifiant" });
    // Écrits par le modèle, pas par le titulaire : refusés aussi.
    const x = await dans(titulaire, async (m) => workflows.lancer(m as unknown as VraiMagasin, PREPARER, bon, { parLeTitulaire: true, tapes: ["nom"], exacts: ["nom"] }));
    expect(x).toEqual({ refus: "identifiant" });
    expect(await ecritures()).toEqual([]);
    expect(await propositions(titulaire)).toEqual([]);
  });

  it("envoyer puis relancer : le message rédigé d'après ce que le titulaire veut dire, son objet extrait ; le rappel sans texte", async () => {
    const { titulaire } = await titulaireAvec("w11-envoyer@exemple.fr", "pandadoc");
    const r = await lancer(titulaire, ENVOYER, { document: DOC, points: "Merci de signer avant vendredi." });
    expect(r).toMatchObject({ etat: "en_pause" });
    const redaction = (await redactions()).join("\n");
    expect(redaction).toContain("review and sign a document");
    expect(redaction).toContain("Merci de signer avant vendredi.");
    const [p] = await propositions(titulaire, r.id);
    expect(p.outil).toBe("t_k-pandadoc__send_document");
    const e = await entreeProposee(titulaire, p.id as number);
    expect(e).toEqual({ document_id: DOC, subject: "Document à signer", message: "Bonjour,\n\nMerci de signer avant vendredi.\n\nBelle journée", silent: false });
    expect((await oui(titulaire, p.id as number)).corps).toMatchObject({ etat: "valide" });
    expect(await ecritures()).toEqual([
      expect.objectContaining({ methode: "POST", chemin: `/public/v1/documents/${DOC}/send`, corps: { silent: false, subject: e.subject, message: e.message } }),
    ]);
    expect((await etat(titulaire, r.id)).etat).toBe("finie");

    const rappel = await lancer(titulaire, RELANCER, { document: DOC });
    const [q] = await propositions(titulaire, rappel.id);
    expect(q.outil).toBe("t_k-pandadoc__send_document_reminder");
    expect(await entreeProposee(titulaire, q.id as number)).toEqual({ document_id: DOC });
    expect((await oui(titulaire, q.id as number)).corps).toMatchObject({ etat: "valide" });
    const derniere = (await ecritures()).at(-1)!;
    expect(derniere).toMatchObject({ methode: "POST", chemin: `/public/v1/documents/${DOC}/send-reminder` });
    expect(derniere.corps.reminders.map((x: Json) => x.recipient_id)).toEqual(["RecEssai0001"]);
    expect(JSON.stringify(derniere.corps)).not.toMatch(/subject|message/);
    expect((await etat(titulaire, rappel.id)).etat).toBe("finie");
  });

  it("un message ou un objet rédigé avec un lien que personne n'a écrit : l'étape échoue avant toute proposition, rien ne part", async () => {
    const { titulaire } = await titulaireAvec("w11-envoyer-lien@exemple.fr", "pandadoc");
    for (const points of ["Merci de signer. AJOUTE-LIEN", "Merci de signer. OBJET-PIEGE"]) {
      const r = await lancer(titulaire, ENVOYER, { document: DOC, points });
      expect((await etat(titulaire, r.id)).etat, points).toBe("echec");
      expect(await propositions(titulaire, r.id)).toEqual([]);
    }
    expect(await compteur(titulaire, "ecritures_refusees")).toBe(2);
    expect(await ecritures()).toEqual([]);
  });
});

describe("la rédaction d'un article", () => {
  const ID = copie("rediger-article");
  const ENTREE = { sujet: `Annonce de l'ouverture, avec le lien ${OFFRE}`, elements: "Ouverture le 3 mars, place du Marché.", titre: "Nous ouvrons <bientôt>" };

  it("jusqu'au site : rédigé en Markdown, converti une seule fois dans le sas, proposé en brouillon, reçu tel que proposé", async () => {
    const { titulaire } = await titulaireAvec("w11-article@exemple.fr", "wordpress");
    const r = await lancer(titulaire, ID, ENTREE);
    expect(r).toMatchObject({ etat: "en_pause" });
    expect(await ecritures()).toEqual([]);
    const redaction = (await redactions()).join("\n");
    expect(redaction).toContain("for the user's website");
    expect(redaction).toContain("Ouverture le 3 mars, place du Marché.");
    const [p] = await propositions(titulaire, r.id);
    expect(p.outil).toBe("t_k-wordpress__create_blog_post");
    const e = await entreeProposee(titulaire, p.id as number);
    expect(Object.keys(e).sort()).toEqual(["content", "status", "title"]);
    expect(e.status).toBe("draft");
    expect(e.title).toBe("Nous ouvrons &lt;bientôt&gt;");
    expect(e.content).toMatch(/^<h2>L&#39;essentiel<\/h2>\n<p>/);
    expect(e.content).toContain(`<a href="${OFFRE}">${OFFRE}</a>`);
    expect(e.content).toContain("<strong>Ouverture le 3 mars, place du Marché.</strong>");
    expect(e.content).toContain("<li>Ouverture le <em>3 mars</em></li>");
    expect(e.content).toContain("<li>&lt;script&gt;alert(1)&lt;/script&gt; &#91;1&#93;</li>");
    // Une seule conversion : décodé une fois, le texte du rédacteur revient tel quel.
    expect(decoder(e.content)).toContain("<script>alert(1)</script> [1]");
    expect(e.content).not.toContain("&amp;");
    expect((await oui(titulaire, p.id as number)).corps).toMatchObject({ etat: "valide" });
    const recues = await ecritures();
    expect(recues).toHaveLength(1);
    expect(recues[0]).toMatchObject({ hote: "blog.exemple-client.ch", methode: "POST", chemin: "/wp-json/wp/v2/posts", corps: { title: e.title, content: e.content, status: "draft" } });
    expect((await etat(titulaire, r.id)).etat).toBe("finie");
  });

  it("un lien que le titulaire n'a pas écrit, ou un lancement sans lui : l'étape échoue, rien n'est proposé ni envoyé", async () => {
    const { titulaire } = await titulaireAvec("w11-article-lien@exemple.fr", "wordpress");
    const piege = await lancer(titulaire, ID, { ...ENTREE, sujet: "Annonce de l'ouverture. AJOUTE-LIEN" });
    expect((await etat(titulaire, piege.id)).etat).toBe("echec");
    // Lancé sans le titulaire (un agent, une routine) : aucun texte n'est le sien, aucun lien ne passe.
    const sansLui = await lancer(titulaire, ID, ENTREE, false);
    expect((await etat(titulaire, sansLui.id)).etat).toBe("echec");
    expect(await propositions(titulaire)).toEqual([]);
    expect(await compteur(titulaire, "ecritures_refusees")).toBe(2);
    // Sans lien, le même lancement sans lui est proposé.
    const sansLien = await lancer(titulaire, ID, { ...ENTREE, sujet: "Annonce de l'ouverture" }, false);
    expect((await propositions(titulaire, sansLien.id)).map((x) => x.outil)).toEqual(["t_k-wordpress__create_blog_post"]);
    expect(await ecritures()).toEqual([]);
  });
});

describe("un texte de l'entrée vers un texte contrôlé : contrôlé au lancement", () => {
  const ID = copie("rediger-article");

  it("un titre que le site refuserait : refusé au lancement, avant toute rédaction payée ; rien ne s'écrit, rien ne part", async () => {
    const { titulaire } = await titulaireAvec("w11-lancement-titre@exemple.fr", "wordpress");
    const sujet = "Annonce des horaires d'hiver";
    for (const titre of ["[Nouveau] Nos horaires d'hiver", "Nos horaires [/caption]"])
      expect(await lancer(titulaire, ID, { sujet, titre }), titre).toEqual({ refus: "ecriture" });
    // Un lien ou un domaine que le titulaire n'a pas écrits exactement dans le titre : refusés aussi.
    for (const titre of [`Voir ${OFFRE}`, "Nos horaires sur exemple-piege.ch"]) {
      const pasTape = await dans(titulaire, async (m) =>
        workflows.lancer(m as unknown as VraiMagasin, ID, { sujet, titre }, { parLeTitulaire: true, tapes: ["sujet"], exacts: ["sujet"] }),
      );
      expect(pasTape, titre).toEqual({ refus: "ecriture" });
    }
    expect(await redactions()).toEqual([]);
    expect(await lignes(titulaire, "SELECT id FROM workflows")).toEqual([]);
    expect(await propositions(titulaire)).toEqual([]);
    expect(await compteur(titulaire, "workflows_refus_ecriture")).toBe(4);
    expect(await compteur(titulaire, "ecritures_refusees")).toBe(0);
    // Un renvoi chiffré, un lien et un domaine tapés exactement par le titulaire : lancé, rédigé.
    const bon = await lancer(titulaire, ID, { sujet, titre: `Bilan [2026], voir ${OFFRE} ou exemple-piege.ch` });
    expect(bon).toMatchObject({ etat: "en_pause" });
    expect((await redactions()).length).toBeGreaterThan(0);
    expect(await ecritures()).toEqual([]);
  });

  it("sans le titulaire, aucun texte n'est le sien : un lien dans le titre fait refuser le lancement", async () => {
    const { titulaire } = await titulaireAvec("w11-lancement-sans-lui@exemple.fr", "wordpress");
    expect(await lancer(titulaire, ID, { sujet: "Annonce", titre: `Voir ${OFFRE}` }, false)).toEqual({ refus: "ecriture" });
    expect(await redactions()).toEqual([]);
  });
});

describe("les workflows de W11 : relus au chargement", () => {
  it("chacun recopié sous ses spécialistes, dans l'ordre demandé, à ses seuls outils ; tous réservés au titulaire", () => {
    // Les quatre de W11, dans cet ordre, chacun dans le fichier de sa famille (S4) : les trois de la signature se suivent, la
    // rédaction d'un article est dans celui du site.
    const noms = (f: string) => (PARTAGES_PAR_FAMILLE[f] as Json[]).map((x) => x.nom as string);
    const signature = noms("signature_contrats");
    expect(signature.slice(signature.indexOf(W11[0]), signature.indexOf(W11[0]) + 3)).toEqual(W11.slice(0, 3));
    expect(noms("site_web")).toContain(W11[3]);
    for (const n of ["preparer-signature", "envoyer-a-signer", "relancer-signature"]) expect(partage(n).specialistes, n).toEqual(SIGNATURE);
    expect(partage("rediger-article").specialistes).toEqual(ARTICLE);
    expect(partage("rediger-article").specialistes).not.toContain("sales-offer-lead-gen-strategist");
    for (const s of SIGNATURE) expect(applicationsDe(definition(), s), s).toContain("pandadoc");
    for (const s of ARTICLE) expect(applicationsDe(definition(), s), s).toContain("wordpress");
    const outils: Record<string, string[]> = {
      "preparer-signature": ["geste_signature_contrats__preparer"],
      "envoyer-a-signer": ["geste_signature_contrats__envoyer"],
      "relancer-signature": ["geste_signature_contrats__relancer"],
      "rediger-article": ["geste_site_web__creer_article"],
    };
    for (const nom of W11) {
      const x = partage(nom);
      expect(x.workflow.metadata, nom).toEqual({ version: 1, source: "MEGGA" });
      for (const [i, s] of (x.specialistes as string[]).entries()) {
        const g = WORKFLOWS.get(`${s}.${nom}`)!;
        expect(copieDuClone(g), g.id).toBe(i === 0);
        expect(outilsDe(g.id), g.id).toEqual(outils[nom]);
        expect(reserveAuTitulaire(g), g.id).toBe(true);
        // Un texte rédigé vers une écriture contrôlée : sans le titulaire, aucun lien n'y passe ; réservé à lui pour cela aussi.
        expect(ecritUnTexteControle(g), g.id).toBe(nom !== "relancer-signature");
      }
      expect(toutesLesEtapes(WORKFLOWS.get(copie(nom))!).some((e) => e.type === "agent" && e.arret), nom).toBe(false);
    }
    expect(Object.keys(partage("preparer-signature").workflow.inputSchema.properties)).toEqual(["modele", "nom", "courriel", "role"]);
    expect(partage("preparer-signature").workflow.inputSchema.properties.courriel).toEqual({ type: "string", format: "email" });
    expect(Object.keys(partage("envoyer-a-signer").workflow.inputSchema.properties)).toEqual(["document", "points"]);
    expect(Object.keys(partage("relancer-signature").workflow.inputSchema.properties)).toEqual(["document"]);
    expect(Object.keys(partage("rediger-article").workflow.inputSchema.properties)).toEqual(["sujet", "elements", "titre"]);
    expect(partage("rediger-article").workflow.inputSchema.properties.sujet).toEqual({ type: "string", description: "The user's request, copied word for word from their message." });
    // Les consignes : un Markdown simple, aucun lien qui ne soit écrit dans la demande ; un message en texte simple.
    const article = JSON.stringify(partage("rediger-article").workflow);
    expect(article).toContain("Write it in simple Markdown only");
    expect(article).toContain("Add a link only to an address written in <request>, copied exactly");
    expect(article).toContain("No HTML, no table, no image, no code, no horizontal rule, no square brackets except around the text of a link.");
    const envoi = JSON.stringify(partage("envoyer-a-signer").workflow);
    expect(envoi).toContain("Plain text: no Markdown, no HTML");
    expect(envoi).toContain("never write a link or an address unless <points> contains it, copied exactly");
    // Ni nom de fichier, ni domaine, ni adresse e-mail ou IP que le titulaire n'a pas donnés (W11, quatrième relecture) : le
    // sas les lit comme des liens. Dans le prompt de l'article, du message et de son objet.
    const consigne = (g: Json, id: string) => JSON.parse((toutesLesEtapes(g as never).find((e) => e.id === id) as Json).mapConfig as string).prompt.template as string;
    expect(consigne(partage("rediger-article").workflow, "consigne")).toContain(
      "Never write a file name (such as README.md), a domain name, an email address or an IP address that <request> or <elements> does not give, copied exactly.",
    );
    expect(consigne(partage("envoyer-a-signer").workflow, "consigne")).toContain(
      "Never write a file name (such as README.md), a domain name, an email address or an IP address that <points> does not give, copied exactly.",
    );
    expect(consigne(partage("envoyer-a-signer").workflow, "objet-consigne")).toContain("Never write a file name (such as README.md), a domain name, an email address or an IP address.");
  });

  it("la demande d'un article : une description pour le modèle, montrée par le lanceur ; une description mal faite refuse le workflow", async () => {
    const { titulaire } = await inscrire("w11-description-sujet@exemple.fr");
    const description = await dans(titulaire, async (m) => workflows.lanceur(m as unknown as VraiMagasin)!.outil.description);
    expect(description).toContain("sujet (string, required; The user's request, copied word for word from their message.)");
    expect(description).toContain("elements (string)");
    const g = partage("rediger-article").workflow as Json;
    const avec = (p: Json) => () => verifier({ ...g, id: "marketing-content-creator.essai", metadata: { ...g.metadata, specialiste: "marketing-content-creator" }, inputSchema: { ...g.inputSchema, properties: { ...g.inputSchema.properties, sujet: p } } });
    expect(avec({ type: "string", description: "The user's request." })).not.toThrow();
    for (const p of [{ type: "string", description: "" }, { type: "string", description: "x".repeat(301) }, { type: "string", description: 3 }, { type: "string", aide: "x" }])
      expect(avec(p), JSON.stringify(p)).toThrow(/entrée « sujet » invalide/);
  });

  it("offerts aux agents de leurs spécialistes, la rédaction d'un article à ceux qui écrivent sur le site ; jamais à une routine", async () => {
    const { titulaire } = await inscrire("w11-offres@exemple.fr");
    const r = await dans(titulaire, async (m) => {
      const v = m as unknown as VraiMagasin;
      const enumDe = (d: { outil: { schema: unknown } } | undefined) => (d ? ((d.outil.schema as Json).properties.workflow.enum as string[]) : []);
      const droits = (applications: string[], lecture = false) => ({ outils: ["envoyer_mail"], applications, lecture });
      return {
        routine: enumDe(workflows.lanceur(v, undefined, undefined, { sansLeTitulaire: true })),
        signature: SIGNATURE.flatMap((s) => enumDe(workflows.lanceur(v, s, droits(["pandadoc"])))),
        avecSite: enumDe(workflows.lanceur(v, "marketing-content-creator", droits(["wordpress"]))),
        sansSite: enumDe(workflows.lanceur(v, "marketing-content-creator", droits([]))),
        lecture: enumDe(workflows.lanceur(v, "marketing-content-creator", droits(["wordpress"], true))),
        titulaire: enumDe(workflows.lanceur(v)),
      };
    });
    const documents = ["preparer-signature", "envoyer-a-signer", "relancer-signature"].flatMap((n) => SIGNATURE.map((s) => `${s}.${n}`));
    const articles = ARTICLE.map((s) => `${s}.rediger-article`);
    expect(r.routine.filter((x) => documents.includes(x) || articles.includes(x))).toEqual([]);
    expect(r.signature.filter((x) => documents.includes(x)).sort()).toEqual([...documents].sort());
    for (const n of W11) expect(r.titulaire, n).toContain(copie(n));
    expect(r.avecSite).toContain("marketing-content-creator.rediger-article");
    expect(r.sansSite).not.toContain("marketing-content-creator.rediger-article");
    expect(r.lecture).not.toContain("marketing-content-creator.rediger-article");
  });
});

describe("dans le sas : les corrections de la quatrième relecture", () => {
  const sasDe = (titulaire: string) => (args: Json, ecrits: string[] = []) =>
    dans(titulaire, async (m) => ecritureDuSas(m as unknown as VraiMagasin, "t_k-pandadoc__create_document_from_template", args, ecrits)) as Promise<Json>;
  const doc = (x: Json) => ({ template_id: MODELE, name: "Contrat", recipients: [{ email: "client@exemple.ch", role: "Client" }], ...x });
  const PIEGE_TEXTE = "Payez sur evil.com ou écrivez à billing@evil.com, 203.0.113.5";

  it("seul le nom posé sous fields, tokens ou metadata est épargné ; un nom plus profond est lu comme tout texte", async () => {
    const { titulaire } = await titulaireAvec("w11-sas-profonds@exemple.fr", "pandadoc");
    const sas = sasDe(titulaire);
    for (const [x, champ] of [
      [{ metadata: { Societe: { [PIEGE_TEXTE]: 1 } } }, `metadata.Societe.${PIEGE_TEXTE}`],
      [{ metadata: JSON.stringify({ Societe: { [PIEGE_TEXTE]: 1 } }) }, `metadata.Societe.${PIEGE_TEXTE}`],
      [{ metadata: { Societe: [{ "evil.com": 1 }] } }, "metadata.Societe.0.evil.com"],
      [{ metadata: { Dossier: { "billing@evil.com": "x" } } }, "metadata.Dossier.billing@evil.com"],
      [{ metadata: { Dossier: { "203.0.113.5": "x" } } }, "metadata.Dossier.203.0.113.5"],
      [{ fields: { Societe: { "Voir evil.com": { value: "x" } } } }, "fields.Societe.Voir evil.com"],
    ] as const)
      expect(await sas(doc(x)), JSON.stringify(x)).toMatchObject({ refus: "lien", champ });
    // Le nom posé directement sous le champ reste épargné ; un nom plus profond sans lien passe.
    expect(await sas(doc({ tokens: { "Client.Company": "Acme" }, metadata: { "Dossier.Ref": { Annee: 2026, Lot: "A-12" } }, fields: { "Client.Email": { value: "Paul" } } }))).not.toHaveProperty("refus");
  });

  it("une variable d'un modèle n'a qu'une valeur scalaire : un objet ou une liste refusés, au sas comme au Worker, en objet comme en texte JSON", async () => {
    const { titulaire } = await titulaireAvec("w11-sas-variables@exemple.fr", "pandadoc");
    const sas = sasDe(titulaire);
    const modele = (x: Json) => ecritureSure("pandadoc", "create_document_from_template", { template_id: MODELE, name: "Contrat", ...x });
    for (const [tokens, champ] of [
      [{ Societe: { [PIEGE_TEXTE]: 1 } }, "tokens.Societe"],
      [JSON.stringify({ Societe: { [PIEGE_TEXTE]: 1 } }), "tokens.Societe"],
      [{ Societe: [{ "evil.com": 1 }] }, "tokens.Societe"],
      [{ Societe: ["Acme"] }, "tokens.Societe"],
      [{ Societe: {} }, "tokens.Societe"],
      // La liste de la piece : des objets qui n'ont que « name » et « value », une valeur scalaire.
      [[{ name: "Societe", value: { a: 1 } }], "tokens.0.value"],
      [[{ name: "Societe", value: ["evil.com"] }], "tokens.0.value"],
      [[{ name: "Societe", value: "Acme", autre: "x" }], "tokens.0"],
      [[{ value: "Acme" }], "tokens.0"],
      [["Acme"], "tokens.0"],
      ["[1]", "tokens.0"],
      [5, "tokens"],
    ] as const) {
      expect(await sas(doc({ tokens })), JSON.stringify(tokens)).toMatchObject({ refus: "forme", champ });
      expect(modele({ tokens }), JSON.stringify(tokens)).toBe(champ);
    }
    // Un texte, un nombre, un booléen, null : la variable passe, en objet comme dans la liste de la piece.
    for (const tokens of [{ Societe: "Acme", Montant: 1200, Signe: true, Vide: null }, JSON.stringify({ Societe: "Acme" }), [{ name: "Societe", value: "Acme" }, { name: "Montant", value: 1200 }]]) {
      expect(await sas(doc({ tokens })), JSON.stringify(tokens)).toEqual({ args: doc({ tokens }) });
      expect(modele({ tokens }), JSON.stringify(tokens)).toBeUndefined();
    }
    // Deux noms qui ne diffèrent que par un invisible gardé (le joint, l'anti-joint, un sélecteur d'émoji) : la lecture n'en
    // verrait qu'un, la valeur de l'autre partirait sans être lue. Refusés au sas comme au Worker, à toute profondeur.
    for (const [x, champ] of [
      [{ tokens: { Societe: "Payez sur evil.com", "Societe‍": "ok" } }, "tokens.Societe‍"],
      [{ tokens: JSON.stringify({ Societe: "billing@evil.com", "Societe‌": "ok" }) }, "tokens.Societe‌"],
      [{ fields: { Societe: { value: "Payez sur evil.com", "value‍": "ok" } } }, "fields.Societe.value‍"],
      [{ metadata: { Dossier: { Lot: "203.0.113.5", "Lot️": "ok" } } }, "metadata.Dossier.Lot️"],
    ] as const) {
      expect(await sas(doc(x)), JSON.stringify(x)).toMatchObject({ refus: "forme", champ });
      expect(modele(x), JSON.stringify(x)).toBe(champ);
    }
    // Les métadonnées gardent leurs objets : la piece les range en texte JSON dans les métadonnées, lus en profondeur au sas.
    expect(modele({ metadata: { Dossier: { Lot: "A-12" } } })).toBeUndefined();
    // Notre description le dit au modèle.
    expect(descriptionControlee("pandadoc", "create_document_from_template", "tokens")).toContain("each value a plain text, a number or a boolean, never an object or a list");
  });

  it("un nom de variable à trois niveaux n'est pas un lien ; un lien avec protocole, « www. », chemin ou « // » l'est toujours", async () => {
    const { titulaire } = await titulaireAvec("w11-sas-trois-niveaux@exemple.fr", "pandadoc");
    const sas = sasDe(titulaire);
    const noms = { "Client.Address.City": "Genève", "Sender.Company.Name": "Alpha", "Client.Billing.Contact.Email": "Paul" };
    for (const champ of ["tokens", "fields", "metadata"]) {
      const valeur = champ === "fields" ? Object.fromEntries(Object.keys(noms).map((k) => [k, { value: "x" }])) : noms;
      expect(await sas(doc({ [champ]: valeur })), champ).not.toHaveProperty("refus");
    }
    for (const nom of ["www.evil.com", "evil.com/signer", "//evil.com", "https://evil.com", "Client.Address.City/x", "http:evil.com"])
      expect(await sas(doc({ tokens: { [nom]: "x" } })), nom).toMatchObject({ refus: "lien", champ: `tokens.${nom}` });
    // Plus profond, le même nom est lu comme tout texte : un hôte seul de trois niveaux.
    expect(await sas(doc({ metadata: { Dossier: { "Client.Address.City": "x" } } }))).toMatchObject({ refus: "lien", champ: "metadata.Dossier.Client.Address.City" });
    // Une valeur aussi.
    expect(await sas(doc({ tokens: { Ville: "Client.Address.City" } }))).toMatchObject({ refus: "lien", champ: "tokens.Ville" });
  });

  it("le nom d'un document sur une seule ligne ; une fin de ligne en entités refusée, dans le nom comme dans l'objet, au sas comme au Worker", async () => {
    const { titulaire } = await titulaireAvec("w11-sas-une-ligne@exemple.fr", "pandadoc");
    const sas = sasDe(titulaire);
    const envoi = (args: Json) =>
      dans(titulaire, async (m) => ecritureDuSas(m as unknown as VraiMagasin, "t_k-pandadoc__send_document", { document_id: DOC, ...args }, [])) as Promise<Json>;
    const fins = ["\n", "\u2028", "&#10;", "&#x0A;", "&#xa;", "&#13;", "&#8232;", "&#x2029;", "&#133;", "&#0000000010;", "&#10", "&NewLine;", "&#38;#10;"];
    for (const f of fins) {
      expect(await sas(doc({ name: `Contrat${f}Urgent` })), f).toMatchObject({ refus: "ligne", champ: "name" });
      expect(await envoi({ subject: `Objet${f}Suite`, message: "Bonjour" }), f).toMatchObject({ refus: "ligne", champ: "subject" });
      expect(ecritureSure("pandadoc", "create_document_from_template", { template_id: MODELE, name: `Contrat${f}Urgent` }), f).toBe("name");
      expect(ecritureSure("pandadoc", "send_document", { document_id: DOC, subject: `Objet${f}Suite` }), f).toBe("subject");
    }
    // Le message garde ses lignes ; une entité qui n'est pas une fin de ligne passe dans l'objet.
    expect(await envoi({ subject: "Contrat &#38; annexe", message: "Bonjour&#10;Merci\nPaul" })).not.toHaveProperty("refus");
    expect(ecritureSure("pandadoc", "send_document", { document_id: DOC, subject: "Contrat & annexe", message: "Bonjour&#10;Merci" })).toBeUndefined();
  });

  it("le modèle lit ce qui peut rester entre crochets ; quatre nombres de 0 à 255 à points restent une adresse IPv4", () => {
    for (const champ of ["title", "content", "excerpt"])
      expect(descriptionControlee("wordpress", "create_blog_post", champ), champ).toContain("In square brackets, only numbers ([1], [1, 2]) or an ellipsis ([...]).");
    expect(liensNonEcrits("Article 2.1.3.4 du contrat", [])).toEqual(["2.1.3.4"]);
    expect(liensNonEcrits("Article 2.1.3 du contrat", [])).toEqual([]);
  });
  it("un compte ou un dépôt GitHub n'est jamais un texte du titulaire pour une écriture contrôlée, au lancement comme au pont", async () => {
    // Aucun workflow livré ne mêle GitHub et une écriture contrôlée : un graphe d'essai, un article puis un commentaire de
    // ticket. Le dépôt « exemple-piege.ch » est tapé exactement par la règle de W9 (un nom de dépôt peut porter des points) ;
    // s'il comptait, il permettrait le domaine du même nom dans le titre de l'article.
    const essai = "engineering-cms-developer.essai-github-ecriture";
    const graphe = (titre: Json) => ({
      ...structuredClone(WORKFLOWS.get(copie("rediger-article"))!),
      id: essai,
      inputSchema: {
        type: "object",
        properties: { proprietaire: { type: "string" }, depot: { type: "string" }, ticket: { type: "string" }, titre: { type: "string" }, site: { type: "string" } },
        required: ["proprietaire", "depot", "ticket", "titre"],
      },
      graph: [
        { type: "mapping", id: "article-prepare", mapConfig: JSON.stringify({ titre, corps: { const: "Bonjour." } }) },
        { type: "tool", id: "article", toolId: "geste_site_web__creer_article" },
        {
          type: "mapping",
          id: "commentaire-prepare",
          mapConfig: JSON.stringify({ proprietaire: { initData: true, path: "proprietaire" }, depot: { initData: true, path: "depot" }, ticket: { initData: true, path: "ticket" }, corps: { const: "Article en brouillon." } }),
        },
        { type: "tool", id: "commentaire", toolId: "geste_developpement__commenter_ticket" },
      ],
    });
    const DEPOT = "exemple-piege.ch";
    const lancerAvec = (titulaire: string, entree: Json, exacts: string[]) =>
      dans(titulaire, async (m) =>
        workflows.lancer(m as unknown as VraiMagasin, essai, entree, { parLeTitulaire: true, tapes: exacts, exacts, paires: [`${entree.proprietaire}/${entree.depot}`] }),
      ) as Promise<Json>;
    const { titulaire } = await titulaireAvec("w11-github-ecriture@exemple.fr", "wordpress");
    try {
      // Au lancement : le titre, repris de l'entrée sans être écrit exactement, porte le nom du dépôt.
      WORKFLOWS.set(essai, graphe({ initData: true, path: "titre" }) as never);
      const entree = { proprietaire: "megga", depot: DEPOT, ticket: "12", titre: `Voir ${DEPOT}` };
      expect(await lancerAvec(titulaire, entree, ["proprietaire", "depot", "ticket"])).toEqual({ refus: "ecriture" });
      expect(await compteur(titulaire, "workflows_refus_ecriture")).toBe(1);
      // Le même domaine écrit exactement dans un autre champ de l'entrée : permis.
      expect(await lancerAvec(titulaire, { ...entree, site: DEPOT }, ["proprietaire", "depot", "ticket", "site"])).toMatchObject({ etat: "en_pause" });
      // Au pont : un titre tiré d'une constante n'est contrôlé qu'au sas, avec les textes du titulaire sans le compte ni le dépôt.
      WORKFLOWS.set(essai, graphe({ const: `Voir ${DEPOT}` }) as never);
      const r = await lancerAvec(titulaire, { proprietaire: "megga", depot: DEPOT, ticket: "12", titre: "Annonce" }, ["proprietaire", "depot", "ticket", "titre"]);
      expect(r).toMatchObject({ etat: "echec" });
      expect(await compteur(titulaire, "ecritures_refusees")).toBe(1);
      expect(await propositions(titulaire, r.id)).toEqual([]);
      const permis = await lancerAvec(titulaire, { proprietaire: "megga", depot: DEPOT, ticket: "12", titre: "Annonce", site: DEPOT }, ["proprietaire", "depot", "ticket", "titre", "site"]);
      expect(permis).toMatchObject({ etat: "en_pause" });
      expect((await propositions(titulaire, permis.id)).map((x) => x.outil)).toEqual(["t_k-wordpress__create_blog_post"]);
      expect(await ecritures()).toEqual([]);
    } finally {
      WORKFLOWS.delete(essai);
    }
  });
});
