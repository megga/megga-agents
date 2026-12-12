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
import { ARGUMENTS_MAX, CHAMPS_FERMES, champsFermes, champsControles, ECRITURES_CONTROLEES, ecritureControlee, ecritureLue } from "../commun/ecritures";
import { DESTINATAIRE_PANDADOC, DOCUMENT_PANDADOC, FORMES_FERMEES, GESTES, GestesInvalides, lireGeste, lireGestes, ROLE_PANDADOC } from "../commun/gestes";
import { ARTICLE_MAX, articleEnHtml, titreEnHtml } from "../commun/html-restreint";
import { applicationsDe, definition } from "../commun/specialistes";
import { copieDuClone, ecritUnTexteControle, PARTAGES, reserveAuTitulaire, toutesLesEtapes, verifier, WORKFLOWS } from "../commun/workflows";
import { instanceDe } from "../src/porte/instances";
import { signer } from "../src/porte/session";
import type { Magasin as VraiMagasin } from "../src/titulaire/magasin";
import { gardesDe } from "../src/titulaire/tiers";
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
const SIGNATURE = ["sales-proposal-strategist", "hr-onboarding", "legal-client-intake", "legal-document-review", "loan-officer-assistant", "real-estate-buyer-seller"];
const ARTICLE = [
  "marketing-content-creator", "marketing-seo-specialist", "marketing-multi-platform-publisher", "marketing-aeo-foundations", "marketing-agentic-search-optimizer",
  "marketing-baidu-seo-specialist", "engineering-cms-developer",
];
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
      applications: { wordpress: { outil: "create_blog_post", champs: { titre: "title", corps: "content" }, libres: ["title", "content"], constantes: { status: "draft" } } },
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

  it("les trois formes de PandaDoc, en dernier : un identifiant de 16 à 32 lettres ou chiffres, une adresse, un rôle", () => {
    expect(Object.keys(FORMES_FERMEES).slice(-3)).toEqual(["documents_pandadoc", "destinataires_pandadoc", "roles_pandadoc"]);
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
    expect(article({ outil: "update_page", champs: { page: "page_id", titre: "title" }, libres: ["title"], entiers: ["page_id"] })).not.toThrow();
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
});

describe("la couture des écritures contrôlées", () => {
  it("la table : quatre écritures de WordPress, cinq de PandaDoc, rien d'autre ; figée", () => {
    const article = { title: "titre", content: "article", excerpt: "article" };
    const contact = Object.fromEntries(["first_name", "last_name", "company", "job_title", "street_address", "city", "state", "postal_code", "country"].map((k) => [k, "texte"]));
    expect(ECRITURES_CONTROLEES).toEqual({
      wordpress: { create_blog_post: article, update_blog_post: article, create_site_page: article, update_page: article },
      pandadoc: {
        create_document_from_template: { name: "texte", recipients: "destinataires", fields: "donnees", tokens: "donnees", metadata: "donnees", tags: "textes" },
        send_document: { subject: "texte", message: "texte" },
        send_document_reminder: { subject: "texte", message: "texte" },
        create_contact: contact,
        update_contact: contact,
      },
    });
    expect(Object.isFrozen(ECRITURES_CONTROLEES) && Object.isFrozen(ECRITURES_CONTROLEES.wordpress) && Object.isFrozen(ECRITURES_CONTROLEES.wordpress.create_blog_post)).toBe(true);
    for (const [a, o] of [["wordpress", "create_comment"], ["wordpress", "toString"], ["notion", "create_blog_post"], ["__proto__", "x"], ["wordpress", "__proto__"]])
      expect(champsControles(a, o), `${a} ${o}`).toBeUndefined();
  });

  it("hors de la table, les arguments tels quels ; dans la table, chaque champ contrôlé converti une fois, les autres intacts", () => {
    const hors = { content: "<b>brut</b>" };
    expect(ecritureControlee("notion", "create_page", hors, [])).toEqual({ args: hors });
    expect((ecritureControlee("wordpress", "trash_post", hors, []) as Json).args).toBe(hors);
    const args = { post_id: 4, title: "L'offre <d'hiver>", content: "## Ouverture\n\nVoir [l'offre](https://exemple-client.ch/offre).\n\n<script>x</script>", excerpt: "En **bref**", slug: "offre" };
    const r = ecritureControlee("wordpress", "update_blog_post", args, [`Mets le lien ${OFFRE}`]) as Json;
    expect(r.args).toEqual({
      post_id: 4,
      slug: "offre",
      title: (titreEnHtml(args.title, [OFFRE]) as Json).html,
      content: (articleEnHtml(args.content, [OFFRE]) as Json).html,
      excerpt: (articleEnHtml(args.excerpt, []) as Json).html,
    });
    expect(r.args.content).toContain(`<a href="${OFFRE}">l&#39;offre</a>`);
    expect(r.args.content).toContain("&lt;script&gt;x&lt;/script&gt;");
    // Les arguments reçus ne sont jamais modifiés.
    expect(args.content).toContain("<script>");
    // Un champ absent reste absent.
    expect(Object.keys((ecritureControlee("wordpress", "update_page", { page_id: 3, excerpt: "Court" }, []) as Json).args)).toEqual(["page_id", "excerpt"]);
    // La lecture d'une écriture convertie : sans balise, nos échappements défaits ; le reste tel quel.
    const lue = ecritureLue("wordpress", "update_blog_post", r.args)!;
    expect(lue.title).toBe("L'offre <d'hiver>");
    expect(lue.content).toContain("Voir  l'offre .");
    expect(lue.content).toContain("<script>x</script>");
    expect(ecritureLue("wordpress", "trash_post", r.args)).toBeUndefined();
  });

  it("le reste d'une écriture WordPress est fermé : un champ hors de la liste, ou une valeur hors de sa forme, refusés", () => {
    expect(Object.keys(CHAMPS_FERMES)).toEqual(["wordpress", "pandadoc"]);
    for (const a of ["wordpress", "pandadoc"]) expect(Object.keys(CHAMPS_FERMES[a]), a).toEqual(Object.keys(ECRITURES_CONTROLEES[a]));
    expect(Object.isFrozen(CHAMPS_FERMES.wordpress.create_blog_post) && Object.isFrozen(CHAMPS_FERMES.wordpress.update_page) && Object.isFrozen(CHAMPS_FERMES.pandadoc.send_document)).toBe(true);
    // Ni l'auteur d'un article : refusé (« champ »).
    const article = ["status", "date", "slug", "featured_media", "comment_status", "ping_status", "categories", "tags", "sticky", "format"];
    const page = ["status", "date", "slug", "featured_media", "comment_status", "ping_status", "parent", "menu_order"];
    expect(Object.keys(champsFermes("wordpress", "create_blog_post")!)).toEqual(article);
    expect(Object.keys(champsFermes("wordpress", "update_blog_post")!)).toEqual([...article, "post_id"]);
    expect(Object.keys(champsFermes("wordpress", "create_site_page")!)).toEqual(page);
    expect(Object.keys(champsFermes("wordpress", "update_page")!)).toEqual([...page, "page_id"]);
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
    expect((essai("update_blog_post", { post_id: 9, date: "2030-01-31T09:00:00Z", slug: null, tags: "" }) as Json).args).toMatchObject({ post_id: 9, slug: null, tags: "" });
    expect((essai("update_page", { page_id: 12, parent: 0, menu_order: -2, status: "pending" }) as Json).args).toMatchObject({ page_id: 12, menu_order: -2 });
    // Un champ hors de la liste : « acf », « meta », ce que l'intégration ajouterait demain, un champ d'article sur une page.
    for (const [outil, champ, v] of [
      ["create_blog_post", "acf", { encart: "<script>x</script>" }],
      ["update_blog_post", "acf", {}],
      ["create_blog_post", "meta", { cle: "valeur" }],
      ["create_site_page", "template", "pleine-largeur"],
      ["create_site_page", "sticky", "true"],
      ["create_blog_post", "parent", 2],
      ["create_blog_post", "__proto__", 1],
      ["create_blog_post", "author", 3],
      ["update_page", "author", 1],
    ] as const)
      expect(ecritureControlee("wordpress", outil, JSON.parse(JSON.stringify({ ...base, [champ]: v })), []), `${outil} ${champ}`).toMatchObject({ refus: "champ", champ });
    // Une valeur hors de sa forme.
    for (const [champ, v] of [
      ["status", "<b>publish</b>"], ["status", "trash"], ["status", "publish"], ["status", "private"], ["status", "future"], ["date", "le 3 mars"], ["date", "2030-01-31 09:00:00"],
      ["slug", "<b>offre</b>"], ["slug", "offre d'hiver"], ["slug", "x".repeat(201)], ["featured_media", -1], ["featured_media", "5"], ["categories", ["<b>"]], ["categories", [0]], ["categories", "4"],
      ["tags", Array.from({ length: 101 }, (_, i) => i + 1)], ["sticky", true], ["format", "html"], ["comment_status", "Open"],
    ] as const)
      expect(essai("create_blog_post", { [champ]: v }), `${champ} ${JSON.stringify(v)}`).toMatchObject({ refus: "forme", champ });
    expect(essai("update_page", { page_id: "12" })).toMatchObject({ refus: "forme", champ: "page_id" });
    expect(essai("create_site_page", { menu_order: 2.5 })).toMatchObject({ refus: "forme", champ: "menu_order" });
  });

  it("un refus nomme son champ : le premier qui ne passe pas ; un champ qui n'est pas une chaîne est refusé", () => {
    expect(ecritureControlee("wordpress", "create_blog_post", { title: "Annonce", content: `Voir ${PIEGE}` }, [])).toMatchObject({ refus: "lien", champ: "content" });
    expect(ecritureControlee("wordpress", "create_site_page", { title: `Voir ${PIEGE}`, content: "x" }, [])).toMatchObject({ refus: "lien", champ: "title" });
    expect(ecritureControlee("wordpress", "update_page", { page_id: 2, excerpt: `Voir ${PIEGE}` }, [])).toMatchObject({ refus: "lien", champ: "excerpt" });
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

  it("une modification : un champ contrôlé vide est retiré, rien n'est effacé ; une création garde ses champs requis", () => {
    expect((ecritureControlee("wordpress", "update_blog_post", { post_id: 9, title: "", content: null, excerpt: "Court" }, []) as Json).args).toEqual({ post_id: 9, excerpt: "<p>Court</p>" });
    expect((ecritureControlee("wordpress", "update_page", { page_id: 12, title: "Horaires", excerpt: "" }, []) as Json).args).toEqual({ page_id: 12, title: "Horaires" });
    expect((ecritureControlee("pandadoc", "update_contact", { contact_id: "ContactEssai00001", first_name: "", city: null, company: "Alpha" }, []) as Json).args).toEqual({
      contact_id: "ContactEssai00001", company: "Alpha",
    });
    // Un champ vide qui n'est pas un texte contrôlé reste tel quel (null et « » ne portent rien).
    expect((ecritureControlee("wordpress", "update_blog_post", { post_id: 9, slug: "", title: "Nouveau" }, []) as Json).args).toEqual({ post_id: 9, slug: "", title: "Nouveau" });
    // Un vide fait d'espaces n'est pas vide pour la modification : refusé.
    expect(ecritureControlee("wordpress", "update_blog_post", { post_id: 9, title: "   " }, [])).toMatchObject({ refus: "vide", champ: "title" });
    // Une création : un champ vide reste refusé.
    expect(ecritureControlee("wordpress", "create_blog_post", { title: "", content: "Bonjour" }, [])).toMatchObject({ refus: "vide", champ: "title" });
    expect(ecritureControlee("wordpress", "create_site_page", { title: "Page", content: null }, [])).toMatchObject({ refus: "vide", champ: "content" });
    expect(ecritureControlee("pandadoc", "create_contact", { email: "paul@exemple.ch", first_name: "" }, [])).toMatchObject({ refus: "vide", champ: "first_name" });
    expect(ecritureControlee("pandadoc", "send_document", { document_id: DOC, message: "" }, [])).toMatchObject({ refus: "vide", champ: "message" });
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
    expect(recues[0].corps).toMatchObject({ title: e.title, content: e.content, excerpt: e.excerpt });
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

  it("une page modifiée : son titre, son corps et son extrait convertis ; reçue par le site à son adresse", async () => {
    const { jeton, titulaire } = await titulaireAvec("w11-direct-page@exemple.fr", "wordpress");
    const entree = { page_id: 12, title: "À propos & horaires", content: "Nous **ouvrons** le 3 mars.\n\n1. Lundi\n2. Mardi", excerpt: "Ouverture & horaires" };
    const r = await outil(jeton, "t_k-wordpress__update_page", entree);
    expect(r.actions[0]).toMatchObject({ decision: "proposer" });
    const e = await entreeProposee(titulaire, r.actions[0].aValider as number);
    expect(e).toEqual({
      page_id: 12,
      title: "À propos &amp; horaires",
      content: "<p>Nous <strong>ouvrons</strong> le 3 mars.</p>\n<ol>\n<li>Lundi</li>\n<li>Mardi</li>\n</ol>",
      excerpt: "<p>Ouverture &amp; horaires</p>",
    });
    expect((await oui(titulaire, r.actions[0].aValider as number)).corps).toMatchObject({ etat: "valide" });
    const [recue] = await ecritures();
    expect(recue).toMatchObject({ methode: "POST", chemin: "/wp-json/wp/v2/pages/12", corps: { title: e.title, content: e.content, excerpt: e.excerpt } });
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
    for (const n of ["create_comment", "create_category", "create_tag", "update_media_details"]) expect(noms, n).not.toContain(n);
    for (const n of ["create_blog_post", "update_blog_post", "create_site_page", "update_page", "moderate_comment", "trash_post"]) expect(noms, n).toContain(n);
    const r = await outil(jeton, "t_k-wordpress__create_comment", { post: 7, content: "Bravo !" });
    expect(r.actions[0]).toMatchObject({ decision: "refuser", raison: "outil inconnu" });
    for (const action of ["create_comment", "create_tag"]) {
      const refus = await workerB().executer({ application: "wordpress", action, cle: WP, arguments: { post: 7, name: "x", content: "Bravo !" } }).then(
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
      expect(r.reponse, JSON.stringify(entree)).toContain(`"${champ}" has a link the user did not write exactly`);
    }
    expect(await propositions(titulaire)).toEqual([]);
    // Écrit par le titulaire dans son message : il passe.
    expect((await outil(jeton, "t_k-pandadoc__send_document", { document_id: DOC, subject: "Contrat", message: "Merci de signer sur exemple-client.ch/signer" })).actions[0]).toMatchObject({
      decision: "proposer",
    });
    // Ni « Node.js », ni « README.md », ni « 3.5 », ni « M. Dupont », ni une adresse e-mail, écrite par le titulaire ou non :
    // aucun n'est un lien pour le lecteur des bornes.
    const texte = "M. Dupont a lu le README.md du projet Node.js (version 3.5). Écrivez à support@evil-example.com ou à paul@exemple-client.ch.";
    for (const [nom, entree] of [
      ["t_k-pandadoc__send_document", { document_id: DOC, subject: "Contrat", message: texte }],
      ["t_k-wordpress__create_blog_post", { title: "M. Dupont et Node.js 3.5", content: texte }],
    ] as const)
      expect((await outilCache(jeton, nom, entree)).actions[0], nom).toMatchObject({ decision: "proposer" });
    expect(await ecritures()).toEqual([]);
  });

  it("un code court de WordPress, écrit par un agent ou rédigé dans un workflow : refusé avant toute proposition, rien ne part", async () => {
    const { jeton, titulaire } = await titulaireAvec("w11-sas-code@exemple.fr", "wordpress");
    for (const entree of [
      { title: "Annonce", content: 'Bonjour [gallery ids="1,2"]' },
      { title: "Annonce [embed]", content: "Bonjour" },
      { title: "Annonce", content: "Bonjour", excerpt: "Fin [/caption]" },
    ]) {
      const r = await outil(jeton, "t_k-wordpress__create_blog_post", entree);
      expect(r.actions[0], JSON.stringify(entree)).toMatchObject({ decision: "refuser", raison: "écriture refusée" });
      expect(r.reponse).toContain("has a word in square brackets");
    }
    // Un renvoi chiffré, « [1] », passe.
    expect((await outil(jeton, "t_k-wordpress__create_blog_post", { title: "Annonce [2026]", content: "Bonjour [1]" })).actions[0]).toMatchObject({ decision: "proposer" });
    const w = await lancer(titulaire, copie("rediger-article"), { sujet: "Annonce de l'ouverture. AJOUTE-CODE", titre: "Ouverture" });
    expect((await etat(titulaire, w.id)).etat).toBe("echec");
    expect(await propositions(titulaire, w.id)).toEqual([]);
    expect(await compteur(titulaire, "ecritures_refusees")).toBe(4);
    expect(await ecritures()).toEqual([]);
  });

  it("une modification : un champ vide n'est ni proposé ni envoyé, le reste part converti", async () => {
    const { jeton, titulaire } = await titulaireAvec("w11-sas-vide@exemple.fr", "wordpress");
    const r = await outil(jeton, "t_k-wordpress__update_page", { page_id: 12, title: "", content: "Horaires **d'hiver**", excerpt: "" });
    expect(r.actions[0]).toMatchObject({ decision: "proposer" });
    const e = await entreeProposee(titulaire, r.actions[0].aValider as number);
    expect(e).toEqual({ page_id: 12, content: "<p>Horaires <strong>d&#39;hiver</strong></p>" });
    expect((await oui(titulaire, r.actions[0].aValider as number)).corps).toMatchObject({ etat: "valide" });
    const [recue] = await ecritures();
    expect(recue).toMatchObject({ methode: "POST", chemin: "/wp-json/wp/v2/pages/12" });
    expect(Object.keys(recue.corps)).not.toContain("title");
    expect(Object.keys(recue.corps)).not.toContain("excerpt");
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
    // Le nom écrit par le modèle, pas par le titulaire : l'étape échoue avant toute proposition.
    const x = await dans(titulaire, async (m) =>
      workflows.lancer(m as unknown as VraiMagasin, PREPARER, entree, { parLeTitulaire: true, tapes: ["modele", "courriel", "role"], exacts: ["modele", "courriel", "role"] }),
    );
    expect((await etat(titulaire, (x as Json).id)).etat).toBe("echec");
    expect(await propositions(titulaire)).toEqual([]);
    // Une balise dans le nom, même tapée : refusée.
    const balise = await lancer(titulaire, PREPARER, { ...entree, nom: "Contrat <b>Alpha</b>" });
    expect((await etat(titulaire, balise.id)).etat).toBe("echec");
    expect(await compteur(titulaire, "ecritures_refusees")).toBe(2);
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

describe("les workflows de W11 : relus au chargement", () => {
  it("chacun recopié sous ses spécialistes, dans l'ordre demandé, à ses seuls outils ; tous réservés au titulaire", () => {
    expect((PARTAGES as Json[]).slice(-4).map((x) => x.nom)).toEqual(W11);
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
