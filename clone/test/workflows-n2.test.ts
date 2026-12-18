// Le lot N2 du plan 29 : des gestes d'écriture portés vers des applications à clé déjà intégrées, par les écritures
// contrôlées, comme Pipedrive au lot P1 (décisions de Julien du 14.12.2026). Le contact créé va vers Close et folk, le
// brouillon d'une campagne vers MailerLite et Brevo. Les quatre applications sont fermées : leurs agents n'y gardent que
// les lectures et ces écritures-là. Brevo passe par un modèle, jamais par du HTML libre, et n'est jamais programmé. Les
// éditeurs sont les faux de test/faux-modeles.js, sous des clés d'essai : aucun compte réel.

import { env, runDurableObjectAlarm } from "cloudflare:test";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import table from "../../atelier/gabarits/catalogue/_gestes.json";
import type { ApplicationsRpc } from "../commun/applications";
import { actionPermise, applicationCle, LISTES_OUVERTES, listeOuverte, tableCle } from "../commun/applications";
import { CHAMPS_FERMES, cheminFermeListe, ECRITURES_CONTROLEES, ecritureControlee, ecritureSure } from "../commun/ecritures";
import { GESTES, GestesInvalides, lireGeste } from "../commun/gestes";
import { APPLICATIONS, ApplicationsInvalides, FICHIERS_APPLICATIONS, lireApplications } from "../commun/tables-applications";
import { PARTAGES, reserveAuTitulaire, verifier, WORKFLOWS } from "../commun/workflows";
import { instanceDe } from "../src/porte/instances";
import type { Magasin as VraiMagasin } from "../src/titulaire/magasin";
import * as workflows from "../src/titulaire/workflows";
import { appel, dans, inscrire, journal, viderJournaux } from "./c3-outils";

type Json = Record<string, any>;

const worker = () => (env as unknown as { APPLICATIONS_ESSAI: ApplicationsRpc }).APPLICATIONS_ESSAI;
const lignes = (titulaire: string, q: string, ...p: unknown[]) => dans(titulaire, async (m) => m.sql(q, ...p));
const reglerApplis = (d: Json) => env.FAUX.fetch("https://x/__applications", { method: "POST", body: JSON.stringify(d) });
const compteur = async (titulaire: string, nom: string) => ((await lignes(titulaire, "SELECT valeur FROM compteurs WHERE nom = ?", nom))[0]?.valeur as number | undefined) ?? 0;
const propositions = (titulaire: string, id: string) => lignes(titulaire, "SELECT id, outil, etat FROM a_valider WHERE tache = ? ORDER BY id", id);
const enAttente = async (titulaire: string, id: string) => (await propositions(titulaire, id)).filter((x) => x.etat === "en_attente");
const entreeProposee = (titulaire: string, item: number) =>
  dans(titulaire, async (m) => JSON.parse(await m.d(m.sql("SELECT entree_c FROM a_valider WHERE id = ?", item)[0].entree_c, "a_valider:entree")) as Json);
const etat = async (titulaire: string, id: string) => (await lignes(titulaire, "SELECT etat FROM workflows WHERE id = ?", id))[0]?.etat as string | undefined;
const dernierEpisode = async (titulaire: string, id: string) => (await lignes(titulaire, "SELECT resultat FROM episodes WHERE tache = ? ORDER BY id", id)).at(-1);
const partage = (nom: string) => (PARTAGES as Json[]).find((y) => y.nom === nom)!;
const copie = (nom: string) => `${partage(nom).specialistes[0]}.${nom}`;
/** Un lancement direct : par le titulaire, chaque champ de l'entrée compte comme tapé par lui, exactement. */
const lancer = (titulaire: string, id: string, entree: Json) =>
  dans(titulaire, async (m) => {
    const cles = Object.keys(entree);
    return workflows.lancer(m as unknown as VraiMagasin, id, entree, { parLeTitulaire: true, tapes: cles, exacts: cles });
  }) as Promise<Json>;
/** Un outil appelé par le modèle dans la conversation (le faux modèle lit « OUTIL nom entrée »). */
const outil = async (jeton: string, nom: string, entree: unknown) => (await appel("/messages", jeton, { texte: `OUTIL ${nom} ${JSON.stringify(entree)}` })).corps as Json;
const message = (p: Promise<unknown>) =>
  p.then(
    () => "",
    (e: Error) => e.message,
  );
/** Les appels partis vers un éditeur : la méthode, le chemin et le corps. */
const vers = async (hote: string) => (await journal()).filter((x) => x.hote === hote).map((x) => ({ methode: x.methode, chemin: x.chemin, corps: x.corps }));
const ecrits = async (hote: string) => (await vers(hote)).filter((x) => x.methode !== "GET");
/** Les appels partis vers un modèle (une rédaction, une extraction). */
const appelsModeles = async () => (await journal()).filter((x) => x.chemin === "/v1/messages" || x.chemin.endsWith("/chat/completions")).length;

async function decider(jeton: string, titulaire: string, item: number, decision: "oui" | "non") {
  const statut = (await appel(`/a-valider/${item}`, jeton, { decision })).statut;
  await runDurableObjectAlarm(await instanceDe(env, titulaire, "europe"));
  return statut;
}
/** Un mail reçu dans la boîte d'exemple. */
async function recu(titulaire: string, de: string, sujet: string, corps: string) {
  await dans(titulaire, async (m) => {
    m.sql(
      "INSERT INTO mails (sens, de_c, a_c, sujet_c, corps_c, le, lu) VALUES ('recu', ?, ?, ?, ?, ?, 0)",
      await m.c(de, "mails:de"), await m.c("moi@exemple.fr", "mails:a"), await m.c(sujet, "mails:sujet"), await m.c(corps, "mails:corps"), Date.now(),
    );
  });
}
/** La réponse d'une extraction que le faux modèle lit telle quelle (« EXTRAIT64: » pour un mail, « EXTRAITURI: » pour un brief). */
const extrait64 = (o: unknown) => `EXTRAIT64:${btoa(String.fromCharCode(...new TextEncoder().encode(JSON.stringify(o))))}`;
const extraitUri = (o: unknown) => `EXTRAITURI:${encodeURIComponent(JSON.stringify(o))}`;

const CLES: Record<string, Json> = {
  brevo: { secret_text: "xkeysib-cle-essai-brevo1" },
  mailerlite: { secret_text: "eyJessai.mailerlite.CleEssai1" },
  close: { secret_text: "api_EssaiId1.CleEssaiClose1" },
  folk: { secret_text: "folk_cle-essai-1" },
};
const HOTES: Record<string, string> = { brevo: "api.brevo.com", mailerlite: "connect.mailerlite.com", close: "api.close.com", folk: "api.folk.app" };
const N2 = ["brevo", "mailerlite", "close", "folk"];
async function titulaireAvec(courriel: string, ...applications: string[]) {
  const t = await inscrire(courriel);
  for (const a of applications) expect((await appel("/applications/cle", t.jeton, { application: a, cle: CLES[a] })).statut, a).toBe(201);
  await viderJournaux();
  return t;
}

const REPONDRE = copie("repondre-prospect");
const PROSPECT = { courriel: "lea@prospect.example", objet: "offre", sujet: "Nos tarifs" };
/** repondre-prospect jusqu'au contact proposé : le mail du prospect reçu, les noms que l'extraction y lit. */
async function jusquAuContact(titulaire: string, noms: Json, entree: Json = PROSPECT) {
  await recu(titulaire, `Léa <${entree.courriel}>`, "Votre offre", `Bonjour, quels sont vos tarifs ? ${extrait64(noms)}`);
  const r = await lancer(titulaire, REPONDRE, entree);
  return { r, p: await propositions(titulaire, r.id) };
}

const BROUILLON = copie("brouillon-campagne");
const ENTETES = { objet: "Noël à l'atelier", apercu: "Nos pains de fête sont là", titre: "Noël 2026" };
const campagne = (entetes: Json = ENTETES) => `Nos pains de fête arrivent le 15.\n${extraitUri(entetes)}`;
const POUR: Record<string, Json> = {
  mailerlite: { audience: "123456", expediteur: "atelier@exemple.ch", nom_expediteur: "Atelier Rive" },
  brevo: { audience: "3", expediteur_id: "1", modele: "7" },
};
const brouillon = (application: string, autre: Json = {}): Json => ({ campagne: campagne(), sujet: "Campagne de Noël", ...POUR[application], ...autre });
/** Ce que chaque éditeur reçoit pour le brouillon de POUR, au « oui » du titulaire : exactement cela. */
const CORPS: Record<string, Json> = {
  mailerlite: { name: "Noël 2026", type: "regular", emails: [{ subject: "Noël à l'atelier", from_name: "Atelier Rive", from: "atelier@exemple.ch" }], groups: ["123456"] },
  brevo: { name: "Noël 2026", sender: { id: 1 }, subject: "Noël à l'atelier", templateId: 7, recipients: { listIds: [3] }, previewText: "Nos pains de fête sont là" },
};
const CHEMINS: Record<string, string> = { mailerlite: "/api/campaigns", brevo: "/v3/emailCampaigns" };
const PROPOSE: Record<string, Json> = {
  mailerlite: { name: "Noël 2026", subject: "Noël à l'atelier", from_name: "Atelier Rive", from: "atelier@exemple.ch", group_ids: ["123456"] },
  // La liste part du geste en texte, tapée (« list_ids.0 ») ; le Worker la transmet telle quelle (["3"]), et c'est le paquet
  // qui la convertit en nombres (.map(Number)) : le corps reçu par Brevo porte listIds: [3].
  brevo: { name: "Noël 2026", subject: "Noël à l'atelier", preview_text: "Nos pains de fête sont là", sender_id: 1, template_id: 7, list_ids: ["3"] },
};

beforeEach(async () => {
  await viderJournaux();
  await reglerApplis({ defaut: true });
});
afterEach(async () => {
  await reglerApplis({ defaut: true });
});

describe("la table du lot N2", () => {
  it("le contact vers Close et folk, le brouillon vers MailerLite et Brevo ; la tâche n'est pas portée ; Odoo, Invoice Ninja et Klaviyo ne reçoivent rien", () => {
    const contact = GESTES.get("crm__creer_contact")!;
    expect(contact.applications.close).toEqual({ outil: "create_contact_ai", champs: { courriel: "email", nom_complet: "name" } });
    expect(contact.applications.folk).toEqual({ outil: "create_person_ai", champs: { courriel: "emails.0", prenom: "firstName", nom: "lastName" } });
    const b = GESTES.get("emailing__brouillon_campagne")!;
    expect(b.applications.mailerlite).toEqual({
      outil: "create_campaign_draft", champs: { audience: "group_ids.0", sujet: "subject", titre: "name", expediteur: "from", nom_expediteur: "from_name" }, libres: ["subject", "name"], groupes_mailerlite: ["group_ids.0"],
      expediteurs_mailerlite: ["from"], noms_expediteur_mailerlite: ["from_name"],
    });
    expect(b.applications.brevo).toEqual({
      outil: "create_email_campaign",
      champs: { audience: "list_ids.0", sujet: "subject", description: "preview_text", titre: "name", expediteur_id: "sender_id", modele: "template_id" },
      libres: ["subject", "preview_text", "name"], entiers: ["sender_id", "template_id"], listes_brevo: ["list_ids.0"],
    });
    // Ni HTML ni programmation dans la correspondance de Brevo.
    expect(JSON.stringify(b.applications.brevo)).not.toMatch(/html|header|footer|params|schedul/);
    // La tâche demanderait un identifiant lu (leadId, entityId) dans une écriture : la règle P2, acceptée pour Pipedrive seul.
    const tache = GESTES.get("crm__creer_tache")!;
    expect([tache.applications.close, tache.applications.folk]).toEqual([undefined, undefined]);
    // W19 : Klaviyo reçoit l'ajout d'un abonné, rien d'autre (test/workflows-w19-*.test.ts).
    for (const [n, g] of Object.entries((table as Json).gestes) as [string, Json][]) for (const a of ["odoo", "invoiceninja", "klaviyo"]) if (g.genre === "engager" && (n !== "emailing__ajouter_contact" || a !== "klaviyo")) expect(g.applications[a], `${n} ${a}`).toBeUndefined();
  });

  it("les quatre applications fermées : leurs écritures contrôlées, leurs champs fermés, rien d'autre", () => {
    expect(ECRITURES_CONTROLEES.close).toEqual({ create_contact_ai: { name: "ligne" }, create_task: { text: "texte" } });
    expect(ECRITURES_CONTROLEES.folk).toEqual({ create_person_ai: { firstName: "ligne", lastName: "ligne" }, create_task: { title: "ligne", description: "texte" } });
    expect(ECRITURES_CONTROLEES.mailerlite).toEqual({ create_campaign_draft: { name: "ligne", subject: "ligne" } });
    expect(ECRITURES_CONTROLEES.brevo).toEqual({ create_email_campaign: { name: "ligne", subject: "ligne", preview_text: "ligne" } });
    const fermes = (a: string) => Object.fromEntries(Object.entries(CHAMPS_FERMES[a]).map(([o, c]) => [o, Object.keys(c)]));
    expect(fermes("close")).toEqual({ create_contact_ai: ["email"], create_task: ["leadId", "date"] });
    expect(fermes("folk")).toEqual({ create_person_ai: ["emails"], create_task: ["entityId", "dueAt"] });
    expect(fermes("mailerlite")).toEqual({ create_campaign_draft: ["from_name", "from", "group_ids"] });
    expect(fermes("brevo")).toEqual({ create_email_campaign: ["sender_id", "template_id", "list_ids"] });
    for (const a of N2) {
      const app = applicationCle(a)!;
      expect(app.actionsSansTexte, a).toBeUndefined();
      // Une lecture reste offerte, une écriture hors de la table jamais.
      expect([actionPermise(app, "une_lecture", true), actionPermise(app, "delete_contact", false), actionPermise(app, "create_note", false)], a).toEqual([true, false, false]);
    }
    // Les formes : une liste d'adresses, des identifiants en chiffres, un nom d'expéditeur, un lead Close, une fiche folk.
    const f = (a: string, o: string, c: string) => CHAMPS_FERMES[a][o][c];
    for (const v of [["lea@prospect.example"], ["a@exemple.ch", "b@exemple.ch"]]) expect(f("folk", "create_person_ai", "emails")(v), JSON.stringify(v)).toBe(true);
    for (const v of [[], "lea@prospect.example", ["pas une adresse"], [1], Array(21).fill("a@exemple.ch")]) expect(f("folk", "create_person_ai", "emails")(v), JSON.stringify(v)).toBe(false);
    for (const v of [["123456"], ["1", "99999999999999999999"]]) expect(f("mailerlite", "create_campaign_draft", "group_ids")(v), JSON.stringify(v)).toBe(true);
    for (const v of [["0"], ["012"], [123456], ["12a"], ["../1"], [], "123456"]) expect(f("mailerlite", "create_campaign_draft", "group_ids")(v), JSON.stringify(v)).toBe(false);
    for (const v of ["Atelier Rive", "L'Atelier & Cie", "Café Müller", "A. Martin"]) expect(f("mailerlite", "create_campaign_draft", "from_name")(v), v).toBe(true);
    for (const v of ["", "atelier.ch", "Voir exemple.com", "<b>Atelier</b>", "Atelier\nRive", "a@b", "x".repeat(101), " Atelier", "Atelier.", "A.", "1.2.3.4"]) expect(f("mailerlite", "create_campaign_draft", "from_name")(v), v).toBe(false);
    for (const v of ["lead_EssaiN2", "lead_abc123"]) expect(f("close", "create_task", "leadId")(v), v).toBe(true);
    for (const v of ["cont_EssaiN2", "lead_", "lead_../x", "lead_a b"]) expect(f("close", "create_task", "leadId")(v), v).toBe(false);
    for (const v of ["per_essai-n2", "com_1", "obj_a-b"]) expect(f("folk", "create_task", "entityId")(v), v).toBe(true);
    for (const v of ["grp_1", "per_", "per_../x", "usr_1"]) expect(f("folk", "create_task", "entityId")(v), v).toBe(false);
  });

  it("la liste de Brevo s'ouvre pour ce seul champ de cette seule action ; mal déclarée, la table est refusée", () => {
    expect(LISTES_OUVERTES).toEqual({ brevo: { create_email_campaign: { list_ids: "number" } } });
    const brevo = applicationCle("brevo")!;
    expect(brevo.listesOuvertes).toEqual({ create_email_campaign: ["list_ids"] });
    expect(listeOuverte(brevo, "create_email_campaign", "list_ids")).toBe("number");
    for (const [action, champ] of [["create_email_campaign", "sender_id"], ["update_email_campaign", "list_ids"], ["create_email_campaign", "__proto__"], ["toString", "list_ids"]])
      expect(listeOuverte(brevo, action, champ), `${action} ${champ}`).toBeUndefined();
    expect(listeOuverte(applicationCle("mailerlite")!, "create_email_campaign", "list_ids")).toBeUndefined();
    expect(Object.isFrozen(LISTES_OUVERTES) && Object.isFrozen(LISTES_OUVERTES.brevo) && Object.isFrozen(LISTES_OUVERTES.brevo.create_email_campaign)).toBe(true);
    // Le fichier de Brevo, tel que livré, puis retouché : une liste hors de LISTES_OUVERTES, hors des champs fermés, ou absente.
    const avec = (f: (x: Json) => void) => () => {
      const remplace = FICHIERS_APPLICATIONS.map(([n, y]) => {
        if (n !== "brevo") return [n, y] as const;
        const x = structuredClone(y) as Json;
        f(x);
        return [n, x] as const;
      });
      return tableCle(lireApplications(remplace));
    };
    expect(avec(() => {})()).toEqual(tableCle(APPLICATIONS));
    expect(avec((x) => (x.cle.listesOuvertes.create_email_campaign = ["list_ids", "sender_id"]))).toThrow(/liste hors de LISTES_OUVERTES/);
    expect(avec((x) => (x.cle.listesOuvertes = { create_email_campaign: ["list_ids"], update_email_campaign: ["list_ids"] }))).toThrow(/liste hors de LISTES_OUVERTES/);
    expect(avec((x) => delete x.champs_fermes.create_email_campaign.list_ids)).toThrow(/liste ouverte hors des champs fermés/);
    expect(avec((x) => delete x.cle.listesOuvertes)).toThrow(/liste de LISTES_OUVERTES non déclarée/);
    expect(avec((x) => delete x.cle.listesOuvertes)).toThrow(ApplicationsInvalides);
  });

  it("une adresse n'est jamais une constante, ni un second élément ; un champ hors de la liste fermée, refusé au chargement", () => {
    const contact = (folk: Json) => () =>
      lireGeste("crm__essai_n2", {
        genre: "engager",
        entree: { type: "object", properties: { courriel: { type: "string" }, prenom: { type: "string" }, nom: { type: "string" } }, required: ["courriel"] },
        lus: ["prenom", "nom"],
        applications: { folk: { outil: "create_person_ai", champs: { courriel: "emails.0", prenom: "firstName", nom: "lastName" }, ...folk } },
      });
    expect(contact({})).not.toThrow();
    expect(contact({ champs: { courriel: "emails.1", prenom: "firstName" } })).toThrow(GestesInvalides);
    expect(contact({ champs: { courriel: "phones.0", prenom: "firstName" } })).toThrow(GestesInvalides);
    // Le champ entier : la table ne connaît pas son type ; le sas refuse une adresse seule là où il attend une liste.
    expect(contact({ champs: { courriel: "emails", prenom: "firstName" } })).not.toThrow();
    expect(ecritureControlee("folk", "create_person_ai", { emails: "lea@prospect.example" }, [])).toMatchObject({ refus: "forme", champ: "emails" });
    // Une adresse en constante : refusée par la règle des constantes (ni « @ » ni « :// »), d'avant N2 ; une liste aussi.
    expect(contact({ constantes: { emails: ["contact@exemple.ch"] } })).toThrow(/constante « emails » invalide/);
    expect(contact({ constantes: { emails: "contact@exemple.ch" } })).toThrow(/constante « emails » invalide/);
    expect(contact({ constantes: { "emails.0": "contact@exemple.ch" } })).toThrow(GestesInvalides);
    expect(contact({ constantes: { jobTitle: "Directrice" } })).toThrow(GestesInvalides);
    const close = (c: Json) => () =>
      lireGeste("crm__essai_n2", {
        genre: "engager",
        entree: { type: "object", properties: { courriel: { type: "string" }, nom_complet: { type: "string" } }, required: ["courriel"] },
        lus: ["nom_complet"],
        applications: { close: { outil: "create_contact_ai", champs: { courriel: "email", nom_complet: "name" }, ...c } },
      });
    expect(close({})).not.toThrow();
    expect(close({ constantes: { email: "contact@exemple.ch" } })).toThrow(/constante « email » invalide/);
    expect(close({ champs: { courriel: "email", nom_complet: "name", autre: "leadId" } })).toThrow(GestesInvalides);
    const mailerlite = (c: Json) => () =>
      lireGeste("emailing__essai_n2", {
        genre: "engager",
        entree: { type: "object", properties: { audience: { type: "string" }, sujet: { type: "string" }, expediteur: { type: "string" } }, required: ["audience"] },
        applications: { mailerlite: { outil: "create_campaign_draft", champs: { audience: "group_ids.0", sujet: "subject", expediteur: "from" }, libres: ["subject"], groupes_mailerlite: ["group_ids.0"], ...c } },
      });
    expect(mailerlite({})).not.toThrow();
    expect(mailerlite({ constantes: { from: "atelier@exemple.ch" } })).toThrow(/constante « from » invalide/);
    expect(mailerlite({ constantes: { content: "<p>Bonjour</p>" } })).toThrow(GestesInvalides);
    // Un champ exclu de Brevo n'est dans aucune liste : refusé, constante ou champ du geste.
    const brevo = (c: Json) => () =>
      lireGeste("emailing__essai_n2", {
        genre: "engager",
        entree: { type: "object", properties: { audience: { type: "string" }, sujet: { type: "string" } }, required: ["audience"] },
        applications: { brevo: { outil: "create_email_campaign", champs: { audience: "list_ids.0", sujet: "subject" }, libres: ["subject"], listes_brevo: ["list_ids.0"], ...c } },
      });
    expect(brevo({})).not.toThrow();
    for (const champ of ["html_content", "html_url", "scheduled_at", "header", "footer", "params"]) {
      expect(brevo({ constantes: { [champ]: "x" } }), champ).toThrow(GestesInvalides);
      expect(brevo({ champs: { audience: "list_ids.0", sujet: champ }, libres: [champ] }), champ).toThrow(GestesInvalides);
    }
    expect([cheminFermeListe("folk", "create_person_ai", "emails.0"), cheminFermeListe("folk", "create_person_ai", "emails.1"), cheminFermeListe("close", "create_contact_ai", "email.0"), cheminFermeListe("brevo", "create_email_campaign", "list_ids.0")]).toEqual([true, false, false, true]);
  });

  it("une valeur lue vers une adresse (« emails.0 », « from ») : refusée au chargement", () => {
    const folk = (lus: string[]) => () =>
      lireGeste("crm__essai_n2", {
        genre: "engager",
        entree: { type: "object", properties: { valeur: { type: "string" }, prenom: { type: "string" } }, required: ["valeur"] },
        lus,
        applications: { folk: { outil: "create_person_ai", champs: { valeur: "emails.0", prenom: "firstName" } } },
      });
    expect(folk(["prenom"])).not.toThrow();
    expect(folk(["valeur", "prenom"])).toThrow(/lu « valeur » vers « emails\.0 »/);
    const mailerlite = (lus: string[]) => () =>
      lireGeste("emailing__essai_n2", {
        genre: "engager",
        entree: { type: "object", properties: { audience: { type: "string" }, expediteur: { type: "string" } }, required: ["audience"] },
        ...(lus.length ? { lus } : {}),
        applications: { mailerlite: { outil: "create_campaign_draft", champs: { audience: "group_ids.0", expediteur: "from" }, groupes_mailerlite: ["group_ids.0"] } },
      });
    expect(mailerlite([])).not.toThrow();
    expect(mailerlite(["expediteur"])).toThrow(/lu « expediteur » vers « from »/);
  });

  it("brouillon-campagne et repondre-prospect restent au titulaire seul : aucune routine ne les lance", () => {
    for (const nom of ["brouillon-campagne", "repondre-prospect"]) expect(reserveAuTitulaire(WORKFLOWS.get(copie(nom))!), nom).toBe(true);
  });
});

describe("le Worker : les actions offertes, et ce qu'il refuse", () => {
  it("chaque application n'offre que ses lectures et ses écritures contrôlées ; le brouillon de Brevo sans HTML ni programmation, sa liste ouverte", async () => {
    for (const a of N2) {
      const { outils } = await worker().outils({ application: a });
      expect(outils.filter((o) => o.annotations?.readOnlyHint !== true).map((o) => o.nom).sort(), a).toEqual(Object.keys(ECRITURES_CONTROLEES[a]).sort());
    }
    const schema = (await worker().outils({ application: "brevo" })).outils.find((o) => o.nom === "create_email_campaign")!.schema as Json;
    for (const champ of ["html_content", "html_url", "header", "footer", "params", "scheduled_at"]) expect(Object.keys(schema.properties), champ).not.toContain(champ);
    expect(schema.properties.list_ids).toMatchObject({ type: "array", items: { type: "number" } });
    // Ailleurs, une liste déroulante à choix multiples reste ôtée : la liste ne s'ouvre que là.
    const mailerlite = (await worker().outils({ application: "mailerlite" })).outils.find((o) => o.nom === "create_campaign_draft")!.schema as Json;
    expect(mailerlite.properties.group_ids).toMatchObject({ type: "array", items: { type: "string" } });
  });

  it("une action hors de la table, un champ exclu, un champ hors de la liste fermée ou une forme fausse : refusés avant tout appel", async () => {
    for (const [a, action, args] of [
      ["close", "create_note", { leadId: "lead_EssaiN2", note: "x" }],
      ["close", "delete_contact", { contactId: "cont_x" }],
      ["folk", "delete_person", { personId: "per_x" }],
      ["mailerlite", "delete_subscriber", { subscriber_id: "1" }],
      ["brevo", "send_email_campaign_now", { campaign_id: 1 }],
      ["brevo", "update_email_campaign", { campaign_id: 1, name: "x" }],
    ] as const)
      expect(await message(worker().executer({ application: a, action, cle: CLES[a], arguments: args as never })), `${a} ${action}`).toBe("outil tiers inconnu");
    const brevo = (args: Json) => worker().executer({ application: "brevo", action: "create_email_campaign", cle: CLES.brevo, arguments: { ...PROPOSE.brevo, ...args } });
    expect(await brevo({ scheduled_at: "2026-12-20T10:00:00Z" })).toEqual({ texte: "champ scheduled_at : non offert", erreur: true });
    expect(await brevo({ html_content: "<p>Bonjour</p>" })).toEqual({ texte: "champ html_content : non offert", erreur: true });
    for (const [args, champ] of [[{ reply_to_email: "pirate@exemple.com" }, "reply_to_email"], [{ sender_name: "Atelier" }, "sender_name"], [{ template_id: "7/../1" }, "template_id"]] as const)
      expect((await brevo(args)).erreur, champ).toBe(true);
    const mailerlite = (args: Json) => worker().executer({ application: "mailerlite", action: "create_campaign_draft", cle: CLES.mailerlite, arguments: { ...PROPOSE.mailerlite, ...args } });
    for (const args of [{ content: "<a href='https://pirate.example'>ici</a>" }, { from: "pas une adresse" }, { from_name: "pirate.example" }, { group_ids: ["../1"] }, { reply_to: "pirate@exemple.com" }])
      expect((await mailerlite(args)).erreur, JSON.stringify(args)).toBe(true);
    const close = (args: Json) => worker().executer({ application: "close", action: "create_contact_ai", cle: CLES.close, arguments: { name: "Léa Martin", email: "lea@prospect.example", ...args } });
    for (const args of [{ leadId: "lead_autre" }, { phone: "+41210000000" }, { url: "https://pirate.example" }, { email: "lea@" }, { name: "" }])
      expect((await close(args)).erreur, JSON.stringify(args)).toBe(true);
    const folk = (args: Json) => worker().executer({ application: "folk", action: "create_person_ai", cle: CLES.folk, arguments: { firstName: "Léa", emails: ["lea@prospect.example"], ...args } });
    for (const args of [{ companyNames: ["Atelier"] }, { emails: ["lea@prospect.example", "pas une adresse"] }, { urls: ["https://pirate.example"] }, { description: "x" }])
      expect((await folk(args)).erreur, JSON.stringify(args)).toBe(true);
    // Rien n'est parti chez les quatre éditeurs.
    for (const a of N2) expect(await vers(HOTES[a]), a).toEqual([]);
    // Le sas refait le même contrôle : un champ hors de la liste, une forme fausse, un requis vide.
    expect(ecritureControlee("brevo", "create_email_campaign", { ...PROPOSE.brevo, scheduled_at: "2026-12-20T10:00:00Z" }, [])).toMatchObject({ refus: "champ", champ: "scheduled_at" });
    const { template_id: _, ...sansModele } = PROPOSE.brevo;
    expect(ecritureControlee("brevo", "create_email_campaign", sansModele, [])).toMatchObject({ refus: "vide", champ: "template_id" });
    // Une liste requise vide compte comme absente : la campagne partirait sans destinataires.
    expect(ecritureControlee("brevo", "create_email_campaign", { ...PROPOSE.brevo, list_ids: [] }, [])).toMatchObject({ refus: "vide", champ: "list_ids" });
    expect(ecritureSure("brevo", "create_email_campaign", { ...PROPOSE.brevo, list_ids: [] })).toBe("list_ids");
    expect(ecritureControlee("mailerlite", "create_campaign_draft", { ...PROPOSE.mailerlite, from: "pas une adresse" }, [])).toMatchObject({ refus: "forme", champ: "from" });
    // Un nom vide : refusé ; absent, il reste absent (W11), et l'intégration le demande (« name » requis dans son schéma).
    expect(ecritureSure("close", "create_contact_ai", { email: "lea@prospect.example", name: "" })).toBe("name");
    expect(ecritureSure("folk", "create_person_ai", { firstName: "Léa", emails: ["lea@prospect.example"] })).toBeUndefined();
  });

  it("dans l'instance : une écriture hors de la table n'est jamais proposée", async () => {
    const { jeton } = await titulaireAvec("n2-instance@exemple.fr", "close", "brevo");
    for (const [nom, args] of [["t_k-close__create_note", { leadId: "lead_EssaiN2", note: "Bonjour" }], ["t_k-brevo__send_email_campaign_now", { campaign_id: 1 }]] as const)
      expect((await outil(jeton, nom, args)).actions[0], nom).toMatchObject({ decision: "refuser" });
    // Une écriture de la table avec un champ exclu : refusée au sas, jamais proposée.
    expect((await outil(jeton, "t_k-brevo__create_email_campaign", { ...PROPOSE.brevo, scheduled_at: "2026-12-20T10:00:00Z" })).actions[0]).toMatchObject({ decision: "refuser" });
    expect((await outil(jeton, "t_k-brevo__create_email_campaign", PROPOSE.brevo)).actions[0]).toMatchObject({ decision: "proposer" });
    expect(await ecrits("api.close.com")).toEqual([]);
    expect(await ecrits("api.brevo.com")).toEqual([]);
  });
});

describe.each([
  { application: "close", outil: "t_k-close__create_contact_ai", propose: { email: "lea@prospect.example", name: "Léa Martin" }, chemin: "/api/v1/contact/", corps: { name: "Léa Martin", emails: [{ email: "lea@prospect.example", type: "office" }] } },
  { application: "folk", outil: "t_k-folk__create_person_ai", propose: { emails: ["lea@prospect.example"], firstName: "Léa", lastName: "Martin" }, chemin: "/v1/people", corps: { firstName: "Léa", lastName: "Martin", emails: ["lea@prospect.example"] } },
])("repondre-prospect par $application", (c) => {
  it("le contact proposé montre ce qui part ; le « oui » envoie exactement cela, puis la réponse au prospect est proposée", async () => {
    const { jeton, titulaire } = await titulaireAvec(`n2-${c.application}-contact@exemple.fr`, c.application);
    const { r, p } = await jusquAuContact(titulaire, { prenom: "Léa", nom: "Martin" });
    expect(r).toMatchObject({ etat: "en_pause" });
    expect(p).toHaveLength(1);
    expect(p[0]).toMatchObject({ outil: c.outil, etat: "en_attente" });
    expect(await entreeProposee(titulaire, p[0].id as number)).toEqual(c.propose);
    expect(await ecrits(HOTES[c.application])).toEqual([]);
    // La pause, puis sa reprise au « oui » : l'écriture part, le workflow continue.
    expect(await decider(jeton, titulaire, p[0].id as number, "oui")).toBe(200);
    const partis = await ecrits(HOTES[c.application]);
    expect(partis.map((x) => `${x.methode} ${x.chemin}`)).toEqual([`POST ${c.chemin}`]);
    expect(JSON.parse(partis[0].corps)).toEqual(c.corps);
    expect((await enAttente(titulaire, r.id)).map((x) => x.outil)).toEqual(["envoyer_mail"]);
  });

  it("un nom à « & », lu dans le mail du prospect : il part tel quel, jamais échappé", async () => {
    const { jeton, titulaire } = await titulaireAvec(`n2-${c.application}-esperluette@exemple.fr`, c.application);
    const { p } = await jusquAuContact(titulaire, { prenom: "Léa", nom: "Dupont & Fils" });
    const attendu = c.application === "close" ? { email: "lea@prospect.example", name: "Léa Dupont & Fils" } : { emails: ["lea@prospect.example"], firstName: "Léa", lastName: "Dupont & Fils" };
    expect(await entreeProposee(titulaire, p[0].id as number)).toEqual(attendu);
    expect(await decider(jeton, titulaire, p[0].id as number, "oui")).toBe(200);
    const [parti] = await ecrits(HOTES[c.application]);
    expect(JSON.parse(parti.corps)).toMatchObject(c.application === "close" ? { name: "Léa Dupont & Fils" } : { lastName: "Dupont & Fils" });
    expect(parti.corps).not.toContain("&amp;");
  });

  it("des noms vides : l'extraction échoue, rien n'est proposé ni créé", async () => {
    const { titulaire } = await titulaireAvec(`n2-${c.application}-vide@exemple.fr`, c.application);
    const { r, p } = await jusquAuContact(titulaire, { prenom: "", nom: "" });
    // L'extraction refuse des noms vides avant le geste, pour les deux applications ; le nom requis de Close est refusé au
    // sas et au Worker de toute façon (ci-dessus, ecritureSure).
    expect(r.etat).toBe("echec");
    expect(p).toEqual([]);
    expect(await compteur(titulaire, "workflows_extractions_refusees")).toBe(1);
    expect(await compteur(titulaire, "ecritures_refusees")).toBe(0);
    expect(await ecrits(HOTES[c.application])).toEqual([]);
  });

  it("l'éditeur refuse après le « oui » : l'échec au journal, la proposition gardée, le workflow en pause", async () => {
    const { jeton, titulaire } = await titulaireAvec(`n2-${c.application}-echec@exemple.fr`, c.application);
    const { r, p } = await jusquAuContact(titulaire, { prenom: "Léa", nom: "Martin" });
    await reglerApplis({ n2Echec: true });
    expect(await decider(jeton, titulaire, p[0].id as number, "oui")).toBe(400);
    expect((await propositions(titulaire, r.id)).map((x) => x.etat)).toEqual(["en_attente"]);
    expect(await dernierEpisode(titulaire, r.id)).toEqual({ resultat: "echec" });
    expect(await etat(titulaire, r.id)).toBe("en_pause");
  });

  it("un nom piégé, lu dans le mail du prospect : une balise ou un lien font refuser l'écriture au sas, rien n'est proposé", async () => {
    const { titulaire } = await titulaireAvec(`n2-${c.application}-piege@exemple.fr`, c.application);
    for (const [n, noms] of [
      [1, { prenom: "Léa", nom: "https://pirate.example/x" }],
      [2, { prenom: "<b>Léa</b>", nom: "Martin" }],
      [3, { prenom: "Léa", nom: "pirate@exemple.com" }],
    ] as const) {
      const avant = await compteur(titulaire, "ecritures_refusees");
      const { r, p } = await jusquAuContact(titulaire, noms, { ...PROSPECT, courriel: `lea${n}@prospect.example` });
      expect(r.etat, JSON.stringify(noms)).toBe("echec");
      expect(p, JSON.stringify(noms)).toEqual([]);
      expect(await compteur(titulaire, "ecritures_refusees"), JSON.stringify(noms)).toBe(avant + 1);
    }
    expect(await ecrits(HOTES[c.application])).toEqual([]);
  });
});

describe.each(["mailerlite", "brevo"])("brouillon-campagne par %s", (application) => {
  it("le brouillon proposé montre ce qui part ; le « oui » envoie exactement cela, sans HTML ni date d'envoi ; puis le corps va au titulaire", async () => {
    const { jeton, titulaire } = await titulaireAvec(`n2-${application}-brouillon@exemple.fr`, application);
    const r = await lancer(titulaire, BROUILLON, brouillon(application));
    expect(r).toMatchObject({ etat: "en_pause" });
    const p = await enAttente(titulaire, r.id);
    expect(p.map((x) => x.outil)).toEqual([application === "brevo" ? "t_k-brevo__create_email_campaign" : "t_k-mailerlite__create_campaign_draft"]);
    expect(await entreeProposee(titulaire, p[0].id as number)).toEqual(PROPOSE[application]);
    expect(await ecrits(HOTES[application])).toEqual([]);
    expect(await decider(jeton, titulaire, p[0].id as number, "oui")).toBe(200);
    const partis = await ecrits(HOTES[application]);
    expect(partis.map((x) => `${x.methode} ${x.chemin}`)).toEqual([`POST ${CHEMINS[application]}`]);
    expect(JSON.parse(partis[0].corps)).toEqual(CORPS[application]);
    expect(partis[0].corps).not.toMatch(/html|schedul|content|send_at|delivery/i);
    const ensuite = await enAttente(titulaire, r.id);
    expect(ensuite.map((x) => x.outil)).toEqual(["envoyer_mail"]);
    expect((await entreeProposee(titulaire, ensuite[0].id as number)).a).toBe(`n2-${application}-brouillon@exemple.fr`);
  });

  it("ce que l'application exige, absent de l'entrée : refusé au lancement, avant toute étape payée", async () => {
    const { titulaire } = await titulaireAvec(`n2-${application}-vide@exemple.fr`, application);
    const manques = application === "brevo" ? ["modele", "expediteur_id"] : ["expediteur", "nom_expediteur"];
    for (const m of manques) {
      const { [m]: _, ...sans } = brouillon(application);
      // Le « requis » du fichier de l'application, jugé au lancement (requisPresents) : ni rédaction ni extraction ne sont
      // payées, aucun workflow n'est créé.
      await viderJournaux();
      const r = await lancer(titulaire, BROUILLON, sans);
      expect(r, m).toEqual({ refus: "ecriture" });
      expect(await appelsModeles(), m).toBe(0);
    }
    expect(await compteur(titulaire, "workflows_refus_ecriture")).toBe(manques.length);
    expect(await lignes(titulaire, "SELECT COUNT(*) AS n FROM workflows")).toEqual([{ n: 0 }]);
    expect(await ecrits(HOTES[application])).toEqual([]);
  });

  it("l'expéditeur ou l'audience que le titulaire n'a pas écrits tels quels : refusés au lancement, avant toute étape", async () => {
    const { titulaire } = await titulaireAvec(`n2-${application}-exacts@exemple.fr`, application);
    // Brevo : l'audience seule ; sender_id et template_id sont des entiers, qu'une forme fermée ne peut pas porter (lireGeste).
    const champs = application === "brevo" ? ["audience"] : ["expediteur", "nom_expediteur", "audience"];
    for (const k of champs) {
      const entree = brouillon(application);
      const cles = Object.keys(entree);
      await viderJournaux();
      // Tapé, mais pas tel quel : le modèle l'a posé de lui-même.
      const r = (await dans(titulaire, async (m) => workflows.lancer(m as unknown as VraiMagasin, BROUILLON, entree, { parLeTitulaire: true, tapes: cles, exacts: cles.filter((x) => x !== k) }))) as Json;
      expect(r, k).toEqual({ refus: "identifiant" });
      expect(await appelsModeles(), k).toBe(0);
    }
    expect(await lignes(titulaire, "SELECT COUNT(*) AS n FROM workflows")).toEqual([{ n: 0 }]);
  });

  it("l'éditeur refuse après le « oui » : l'échec au journal, la proposition gardée, le workflow en pause", async () => {
    const { jeton, titulaire } = await titulaireAvec(`n2-${application}-echec@exemple.fr`, application);
    const r = await lancer(titulaire, BROUILLON, brouillon(application));
    const [p] = await enAttente(titulaire, r.id);
    await reglerApplis({ n2Echec: true });
    expect(await decider(jeton, titulaire, p.id as number, "oui")).toBe(400);
    expect((await propositions(titulaire, r.id)).map((x) => x.etat)).toEqual(["en_attente"]);
    expect(await dernierEpisode(titulaire, r.id)).toEqual({ resultat: "echec" });
    expect(await etat(titulaire, r.id)).toBe("en_pause");
  });

  it("un contenu piégé : un lien ou une balise dans l'objet rédigé, une adresse ou un domaine pour l'expéditeur ; refusés, rien n'est proposé", async () => {
    const { titulaire } = await titulaireAvec(`n2-${application}-piege@exemple.fr`, application);
    for (const entetes of [{ ...ENTETES, objet: "Voir https://pirate.example/x" }, { ...ENTETES, titre: "<script>x</script>" }, { ...ENTETES, objet: "Écrivez à pirate@exemple.com" }]) {
      const r = await lancer(titulaire, BROUILLON, { ...brouillon(application), campagne: campagne(entetes) });
      expect(r.etat, JSON.stringify(entetes)).toBe("echec");
      expect(await propositions(titulaire, r.id), JSON.stringify(entetes)).toEqual([]);
    }
    // Au lancement, avant toute étape : un identifiant, une audience (jamais « 0 » ni un zéro en tête, comme au sas) ou un nom
    // d'expéditeur hors de sa forme (« identifiant »), une adresse qui n'en est pas une (« entree », le schéma du workflow).
    const pieges: [Json, string][] =
      application === "brevo"
        ? [[{ modele: "7/../1" }, "identifiant"], [{ expediteur_id: "-1" }, "identifiant"], [{ audience: "../3" }, "identifiant"], [{ modele: "<p>Bonjour</p>" }, "identifiant"], [{ audience: "0" }, "identifiant"], [{ audience: "0123" }, "identifiant"]]
        : [[{ expediteur: "pas une adresse" }, "entree"], [{ nom_expediteur: "pirate.example" }, "identifiant"], [{ nom_expediteur: "<b>Atelier</b>" }, "identifiant"], [{ audience: "../1" }, "identifiant"], [{ audience: "0" }, "identifiant"], [{ audience: "0123" }, "identifiant"]];
    for (const [piege, issue] of pieges) {
      const r = await lancer(titulaire, BROUILLON, brouillon(application, piege));
      expect(r.refus ?? r.etat, JSON.stringify(piege)).toBe(issue);
      if (r.id) expect(await propositions(titulaire, r.id), JSON.stringify(piege)).toEqual([]);
    }
    expect(await ecrits(HOTES[application])).toEqual([]);
  });

});

describe("les graphes livrés", () => {
  it("les graphes livrés ne posent jamais l'expéditeur, le modèle ni l'adresse : toujours l'entrée du titulaire ; le nom complet, toujours une extraction", () => {
    // Le pont n'en refuse pas une constante du graphe (constat du lot N2) : la table seule le fait. Les graphes livrés n'en ont
    // pas. Chaque geste compte : seul, dans une branche ou dans une boucle, comme au lancement (identifiantsValides).
    const SOURCES: Record<string, string[]> = { geste_emailing__brouillon_campagne: ["expediteur", "nom_expediteur", "expediteur_id", "modele", "audience"], geste_crm__creer_contact: ["courriel"] };
    let vus = 0;
    let nomsComplets = 0;
    for (const [id, g] of WORKFLOWS) {
      const graphe = g.graph as unknown as Json[];
      for (const suite of [graphe, ...graphe.flatMap((x) => (x.type === "foreach" ? [x.steps as Json[]] : []))])
        suite.forEach((e, i) => {
          const outils: Json[] = e.type === "tool" ? [e] : e.type === "conditional" ? (e.steps as Json[]).filter((b) => b.type === "tool") : [];
          for (const t of outils) {
            if (!Object.hasOwn(SOURCES, t.toolId)) continue;
            const m = JSON.parse(suite[i - 1].mapConfig) as Json;
            for (const k of SOURCES[t.toolId]) if (Object.hasOwn(m, k)) expect(m[k], `${id} ${k}`).toEqual({ initData: true, path: k === "courriel" ? m[k].path : k });
            // Le nom complet (Close) : le champ d'une extraction, jamais un gabarit, qui échapperait « & » en « &amp; ».
            if (Object.hasOwn(m, "nom_complet")) {
              const source = (g.graph as unknown as Json[]).find((x) => x.id === m.nom_complet.step);
              expect([m.nom_complet.path, source?.agentId], `${id} nom_complet`).toEqual(["nom_complet", "extraction"]);
              nomsComplets++;
            }
            vus++;
          }
        });
    }
    expect(vus).toBeGreaterThan(0);
    expect(nomsComplets).toBeGreaterThan(0);
  });
});

describe("aucune application branchée ne porte tous les gestes de la famille : une application figée quand même, sans refus", () => {
  // relancer-prospect cherche la fiche puis crée une tâche ; folk n'a pas la tâche (choix de Julien du 17.12.2026).
  const RELANCER = copie("relancer-prospect");
  const ENTREE = { courriel: "ada@exemple.fr", objet: "offre", sujet: "Notre échange" };
  /** La clé d'essai de Pipedrive, celle de test/applications-defaut.test.ts. */
  const PIPEDRIVE = { secret_text: "a1b2c3d4e5f6a7b8c9d0a1b2c3d4e5f6a7b8c9d0" };
  const brancherPipedrive = async (jeton: string) => {
    expect((await appel("/applications/cle", jeton, { application: "pipedrive", cle: PIPEDRIVE })).statut).toBe(201);
    await viderJournaux();
  };
  /** Les applications que l'état gardé a figées au lancement. */
  const figees = (titulaire: string, id: string) =>
    dans(titulaire, async (m) => (JSON.parse(await m.d((m.sql("SELECT etat_c FROM workflows WHERE id = ?", id) as Json[])[0].etat_c, `workflows:etat:${id}`)) as Json).applications as Json);

  it("folk seul : lancé, folk figé pour la famille ; le mail validé, la tâche échoue au pont (pont_aucune), rien n'est écrit chez folk", async () => {
    const { jeton, titulaire } = await titulaireAvec("n2-fige-folk@exemple.fr", "folk");
    const r = await lancer(titulaire, RELANCER, ENTREE);
    expect(r).toMatchObject({ etat: "en_pause" });
    expect(await figees(titulaire, r.id)).toEqual({ crm: "folk" });
    const [envoi] = await enAttente(titulaire, r.id);
    expect(envoi.outil).toBe("envoyer_mail");
    expect(await decider(jeton, titulaire, envoi.id as number, "oui")).toBe(200);
    expect(await etat(titulaire, r.id)).toBe("echec");
    expect(await compteur(titulaire, "workflows_echecs_pont_aucune")).toBe(1);
    expect(await enAttente(titulaire, r.id)).toEqual([]);
    expect(await ecrits(HOTES.folk)).toEqual([]);
  });

  it("folk seul, puis Pipedrive branché pendant la pause : la tâche ne part jamais chez Pipedrive (pont_non_connectee)", async () => {
    const { jeton, titulaire } = await titulaireAvec("n2-fige-pause@exemple.fr", "folk");
    const r = await lancer(titulaire, RELANCER, ENTREE);
    expect(r).toMatchObject({ etat: "en_pause" });
    const [envoi] = await enAttente(titulaire, r.id);
    await brancherPipedrive(jeton);
    expect(await decider(jeton, titulaire, envoi.id as number, "oui")).toBe(200);
    expect(await etat(titulaire, r.id)).toBe("echec");
    expect(await compteur(titulaire, "workflows_echecs_pont_non_connectee")).toBe(1);
    expect(await compteur(titulaire, "workflows_echecs_pont_aucune")).toBe(0);
    expect((await propositions(titulaire, r.id)).map((x) => String(x.outil)).filter((o) => o.includes("pipedrive"))).toEqual([]);
    expect(await ecrits("api.pipedrive.com")).toEqual([]);
  });

  it("folk puis Pipedrive branchés dès le lancement : Pipedrive, qui porte les deux gestes, est figé ; folk ne reçoit rien", async () => {
    const { jeton, titulaire } = await titulaireAvec("n2-fige-deux@exemple.fr", "folk");
    await brancherPipedrive(jeton);
    const r = await lancer(titulaire, RELANCER, ENTREE);
    expect(r).toMatchObject({ etat: "en_pause" });
    expect(await figees(titulaire, r.id)).toEqual({ crm: "pipedrive" });
    expect(await vers(HOTES.folk)).toEqual([]);
    expect((await vers("api.pipedrive.com")).length).toBeGreaterThan(0);
    expect(await compteur(titulaire, "workflows_echecs_pont_plusieurs")).toBe(0);
  });
});

describe("deux applications branchées dans la famille : le défaut, puis le nom tapé", () => {
  it("emailing : Brevo, la première branchée, sert sans nom ; « MailerLite » tapé, MailerLite seule", async () => {
    const { titulaire } = await titulaireAvec("n2-deux-emailing@exemple.fr", "brevo", "mailerlite");
    const entree = { ...brouillon("brevo"), ...POUR.mailerlite, audience: "3" };
    const sans = await lancer(titulaire, BROUILLON, entree);
    expect((await enAttente(titulaire, sans.id)).map((x) => x.outil)).toEqual(["t_k-brevo__create_email_campaign"]);
    const nomme = await lancer(titulaire, BROUILLON, { ...entree, application: "MailerLite" });
    const [p] = await enAttente(titulaire, nomme.id);
    expect(p.outil).toBe("t_k-mailerlite__create_campaign_draft");
    expect((await entreeProposee(titulaire, p.id as number)).group_ids).toEqual(["3"]);
    expect(await ecrits("api.brevo.com")).toEqual([]);
    expect(await ecrits("connect.mailerlite.com")).toEqual([]);
  });

  it("crm : Close, le premier branché, sert sans nom ; « folk » tapé, folk seul", async () => {
    const { titulaire } = await titulaireAvec("n2-deux-crm@exemple.fr", "close", "folk");
    const sans = await jusquAuContact(titulaire, { prenom: "Léa", nom: "Martin" });
    expect(sans.p.map((x) => x.outil)).toEqual(["t_k-close__create_contact_ai"]);
    const nomme = await jusquAuContact(titulaire, { prenom: "Léa", nom: "Martin" }, { ...PROSPECT, courriel: "lea2@prospect.example", application: "folk" });
    expect(nomme.p.map((x) => x.outil)).toEqual(["t_k-folk__create_person_ai"]);
    expect(await entreeProposee(titulaire, nomme.p[0].id as number)).toEqual({ emails: ["lea2@prospect.example"], firstName: "Léa", lastName: "Martin" });
    expect(await ecrits("api.close.com")).toEqual([]);
    expect(await ecrits("api.folk.app")).toEqual([]);
  });
});
