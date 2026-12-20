// Le lot P2 du bloc P du plan 29 (17.12.2026) : les écritures contrôlées de Pipedrive, chacune proposée, déclarée champ par
// champ (atelier/gabarits/catalogue/_applications/pipedrive.json). La note en HTML échappé, l'affaire créée à une étape
// nommée, l'étape changée après comparaison, la personne et un champ personnalisé complétés après relecture (choix 5), et la
// recherche des affaires ouvertes d'une adresse (choix 8). Face au faux Pipedrive (test/faux-modeles.js), bâti sur la
// spécification publique de l'éditeur : aucun compte réel, aucun relevé.

import { env } from "cloudflare:test";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import type { ApplicationsRpc } from "../commun/applications";
import { ecritureControlee } from "../commun/ecritures";
import { journal, viderJournaux } from "./c3-outils";

type Json = Record<string, any>;

const CLE = { secret_text: "a1b2c3d4e5f6a7b8c9d0a1b2c3d4e5f6a7b8c9d0" };
const worker = () => (env as unknown as { APPLICATIONS_ESSAI: ApplicationsRpc }).APPLICATIONS_ESSAI;
const faire = (action: string, args: Json = {}) => worker().executer({ application: "pipedrive", action, cle: CLE, arguments: args });
const ecrit = async (action: string, args: Json) => {
  const r = await faire(action, args);
  expect(r.erreur, `${action} ${r.texte}`).toBe(false);
  return JSON.parse(r.texte) as Json;
};
const refuse = async (action: string, args: Json) => {
  const r = await faire(action, args);
  expect(r.erreur, `${action} ${r.texte}`).toBe(true);
  return r.texte;
};
const regler = (d: Json) => env.FAUX.fetch("https://x/__applications", { method: "POST", body: JSON.stringify(d) });
const recues = async () => (await journal()).filter((x) => x.hote === "api.pipedrive.com");
const lignes = async () => (await recues()).map((x) => `${x.methode} ${x.chemin}${x.q}`);
/** Le corps de la seule écriture partie (PATCH, POST ou PUT), lu en JSON ; une erreur s'il n'y en a pas exactement une. */
const ecriture = async () => {
  const e = (await recues()).filter((x) => x.methode !== "GET");
  expect(e, "une écriture").toHaveLength(1);
  return { ligne: `${e[0].methode} ${e[0].chemin}`, corps: JSON.parse(e[0].corps) as Json };
};
const aucuneEcriture = async () => expect((await recues()).filter((x) => x.methode !== "GET")).toEqual([]);
const RIEN = "Nothing was changed in Pipedrive.";
/**
 * Une erreur ordinaire, jamais « incertaine » : le moteur lève « incertain : l'application n'a pas répondu » (moteur.ts,
 * executer), que l'appel rejette ; ici, le rejet est rattrapé et son message gardé, pour que l'essai voie l'un ou l'autre.
 */
const ordinaire = async (action: string, args: Json) => {
  const r = (await faire(action, args).catch((e: Error) => ({ leve: e.message }))) as Json;
  expect(JSON.stringify(r), action).not.toContain("incertain");
  expect(r, action).toMatchObject({ erreur: true });
  return r.texte as string;
};
/** Les clés des champs du faux, quarante signes. */
const CLE_CHAMP = (n: string) => n.repeat(40).slice(0, 40);

beforeEach(async () => {
  await viderJournaux();
  await regler({ defaut: true });
});
afterEach(async () => {
  await regler({ defaut: true });
});

describe("le sas : chaque champ déclaré, chaque forme fermée", () => {
  const sas = (outil: string, args: Json) => ecritureControlee("pipedrive", outil, args, "");

  it("add_note : le texte contrôlé, un identifiant entier ou en chiffres ; une balise, un autre champ ou un identifiant mal formé refusés", () => {
    expect(sas("add_note", { content: "Visite faite.", person_id: 5 })).toEqual({ args: { content: "Visite faite.", person_id: 5 } });
    expect(sas("add_note", { content: "Visite faite.", deal_id: "11" })).toEqual({ args: { content: "Visite faite.", deal_id: "11" } });
    expect(sas("add_note", { content: "<b>Visite</b>", person_id: 5 })).toMatchObject({ refus: "balise", champ: "content" });
    expect(sas("add_note", { content: "", person_id: 5 })).toMatchObject({ refus: "vide", champ: "content" });
    for (const id of ["05", "abc", -1, 0, 1.5, "1234567890123456"]) expect(sas("add_note", { content: "x", deal_id: id }), String(id)).toMatchObject({ refus: "forme", champ: "deal_id" });
    expect(sas("add_note", { content: "x", org_id: 3 })).toMatchObject({ refus: "champ", champ: "org_id" });
  });

  it("create_deal : un montant en nombre, une devise en trois capitales, un jour ; le titre, le tunnel et l'étape en une ligne", () => {
    const ok = { title: "Villa Lutry", value: 890000, currency: "CHF", expected_close_date: "2027-03-31", person_id: 5, pipeline: "Mandats", stage: "Mandat signé" };
    expect(sas("create_deal", ok)).toEqual({ args: ok });
    expect(sas("create_deal", { ...ok, value: "890000" })).toMatchObject({ refus: "forme", champ: "value" });
    for (const c of ["chf", "CHFR", "€"]) expect(sas("create_deal", { ...ok, currency: c }), c).toMatchObject({ refus: "forme", champ: "currency" });
    expect(sas("create_deal", { ...ok, expected_close_date: "31.03.2027" })).toMatchObject({ refus: "forme", champ: "expected_close_date" });
    expect(sas("create_deal", { ...ok, stage: "Mandat\nsigné" })).toMatchObject({ champ: "stage" });
    expect(sas("create_deal", { ...ok, title: "" })).toMatchObject({ refus: "vide", champ: "title" });
    expect(sas("create_deal", { ...ok, stage_id: 9 })).toMatchObject({ refus: "champ", champ: "stage_id" });
  });

  it("update_deal_stage, update_person, update_*_field : l'identifiant fermé, l'adresse et le téléphone à leur forme, rien d'autre", () => {
    expect(sas("update_deal_stage", { id: 11, stage: "Premier contact", current_stage: "ETAPE_ESSAI_PIPEDRIVE" })).toMatchObject({ args: { id: 11 } });
    expect(sas("update_deal_stage", { id: 11, stage: "Premier contact", current_stage: "" })).toMatchObject({ refus: "vide", champ: "current_stage" });
    expect(sas("update_deal_stage", { id: 11, stage_id: 6, stage: "x", current_stage: "y" })).toMatchObject({ refus: "champ", champ: "stage_id" });
    expect(sas("update_person", { id: 5, email: "ada.nouvelle@exemple.fr", current_email: "ada@exemple.fr" })).toMatchObject({ args: { id: 5 } });
    expect(sas("update_person", { id: 5, email: "pas une adresse" })).toMatchObject({ refus: "forme", champ: "email" });
    expect(sas("update_person", { id: 5, name: "Ada" })).toMatchObject({ refus: "champ", champ: "name" });
    expect(sas("update_deal_field", { id: 11, field: "Type de bien", field_value: "<i>Villa</i>" })).toMatchObject({ refus: "balise", champ: "field_value" });
    expect(sas("update_person_field", { id: 5, field: "Surface", field_value: "95", current_field_value: "" })).toEqual({ args: { id: 5, field: "Surface", field_value: "95" } });
  });
});

describe("add_note : la note en HTML échappé, sur une affaire ou une personne", () => {
  it("chaque signe échappé, un paragraphe par bloc, une fin de ligne en <br> ; la note posée sur la personne", async () => {
    const r = await ecrit("add_note", { content: "Visite faite : prix < 900k & \"offre\" d'Ada.\nRappel lundi.\n\n  Second bloc  ", person_id: 5 });
    expect(r).toEqual({ id: 51, person_id: 5, add_time: "2026-12-17 10:00:00" });
    const { ligne, corps } = await ecriture();
    expect(ligne).toBe("POST /v1/notes");
    expect(corps).toEqual({ content: "<p>Visite faite : prix &lt; 900k &amp; &quot;offre&quot; d&#39;Ada.<br>Rappel lundi.</p><p>Second bloc</p>", person_id: 5 });
  });

  it("sur une affaire, l'identifiant en chiffres ; ni les deux, ni aucun : rien ne part", async () => {
    await ecrit("add_note", { content: "Offre reçue.", deal_id: "11" });
    expect((await ecriture()).corps).toEqual({ content: "<p>Offre reçue.</p>", deal_id: 11 });
    await viderJournaux();
    expect(await refuse("add_note", { content: "x", deal_id: 11, person_id: 5 })).toContain("exactly one of deal_id or person_id");
    expect(await refuse("add_note", { content: "x" })).toContain("exactly one of deal_id or person_id");
    expect(await recues()).toEqual([]);
  });

  it("une écriture refusée par Pipedrive (400) : une erreur rendue ; un refus avant l'écriture aussi, jamais incertain", async () => {
    await regler({ pdEcritureRefusee: true });
    // Un 400 de Pipedrive : rendu comme une erreur, sans lever « incertain » (moteur.ts, executer).
    await ordinaire("add_note", { content: "x", person_id: 5 });
    await regler({ defaut: true });
    await regler({ pdEtapeDeplacee: true });
    expect(await ordinaire("update_deal_stage", { id: 11, stage: "Premier contact", current_stage: "ETAPE_ESSAI_PIPEDRIVE" })).toContain(RIEN);
  });

  it("une panne (502, 503) sur une lecture d'avant l'écriture : une erreur ordinaire qui dit que rien n'a changé, jamais incertaine", async () => {
    const RELECTURE = "Reading Pipedrive before the change failed, so nothing was changed in Pipedrive.";
    await regler({ pdRelecturePanne: true });
    for (const [action, args] of [
      ["update_deal_stage", { id: 11, stage: "Premier contact", current_stage: "ETAPE_ESSAI_PIPEDRIVE" }],
      ["update_deal_field", { id: 11, field: "Type de bien", field_value: "Appartement", current_field_value: "Villa" }],
    ] as [string, Json][])
      expect(await ordinaire(action, args), action).toContain(RELECTURE);
    await regler({ defaut: true });
    await regler({ pdEtapesPanne: true });
    expect(await ordinaire("create_deal", { title: "A", stage: "Premier contact" })).toContain(RELECTURE);
    expect(await ordinaire("create_deal", { title: "A", pipeline: "Mandats" })).toContain(RELECTURE);
    await aucuneEcriture();
  });
});

describe("create_deal : le tunnel et l'étape par leur nom", () => {
  it("le tunnel et l'étape nommés : l'étape de ce tunnel, envoyée par son identifiant ; le montant, la devise, le jour", async () => {
    const r = await ecrit("create_deal", { title: "Villa Lutry", value: 890000, currency: "CHF", expected_close_date: "2027-03-31", person_id: 5, pipeline: "mandats", stage: "Mandat  signé" });
    expect(r).toMatchObject({ id: 61, title: "Villa Lutry", stage_id: 9 });
    expect((await ecriture()).corps).toEqual({ title: "Villa Lutry", value: 890000, currency: "CHF", expected_close_date: "2027-03-31", person_id: 5, stage_id: 9 });
    expect(await lignes()).toContain("GET /api/v2/stages?pipeline_id=2&limit=500");
  });

  it("un montant, une devise ou une personne vides : ignorés, rien de plus n'est envoyé", async () => {
    await ecrit("create_deal", { title: "D", value: "", currency: "", person_id: "" });
    expect((await ecriture()).corps).toEqual({ title: "D" });
  });

  it("le tunnel seul : sa première étape ; l'étape seule : cherchée dans tous les tunnels ; ni l'un ni l'autre : Pipedrive place l'affaire", async () => {
    await ecrit("create_deal", { title: "A", pipeline: "TUNNEL_ESSAI_PIPEDRIVE" });
    expect((await ecriture()).corps).toEqual({ title: "A", stage_id: 6 });
    await viderJournaux();
    await ecrit("create_deal", { title: "B", stage: "ETAPE_ESSAI_PIPEDRIVE" });
    expect((await ecriture()).corps).toEqual({ title: "B", stage_id: 7 });
    await viderJournaux();
    await ecrit("create_deal", { title: "C" });
    expect(await lignes()).toEqual(["POST /api/v2/deals"]);
    expect((await ecriture()).corps).toEqual({ title: "C" });
  });

  it("un tunnel ou une étape inconnus, une étape d'un autre tunnel, deux étapes du même nom : refusés, rien ne part", async () => {
    expect(await refuse("create_deal", { title: "A", pipeline: "Ventes" })).toBe(`No pipeline named "Ventes". ${RIEN}`);
    expect(await refuse("create_deal", { title: "A", pipeline: "Mandats", stage: "Premier contact" })).toBe(`No stage named "Premier contact" in the pipeline "Mandats". ${RIEN}`);
    expect(await refuse("create_deal", { title: "A", stage: "Visite" })).toBe(`No stage named "Visite" in any pipeline. ${RIEN}`);
    // Une étape supprimée ne compte pas.
    expect(await refuse("create_deal", { title: "A", stage: "Étape supprimée" })).toContain("No stage named");
    await regler({ pdEtapeDouble: true });
    // Cherchée dans tous les tunnels : le nom du tunnel est demandé ; dans le tunnel nommé, deux étapes du même nom.
    expect(await refuse("create_deal", { title: "A", stage: "Premier contact" })).toBe(`Several pipelines have a stage named "Premier contact"; give the pipeline's name too. ${RIEN}`);
    expect(await refuse("create_deal", { title: "A", pipeline: "TUNNEL_ESSAI_PIPEDRIVE", stage: "Premier contact" })).toBe(
      `Several stages are named "Premier contact" in the pipeline "TUNNEL_ESSAI_PIPEDRIVE"; rename them in Pipedrive first. ${RIEN}`,
    );
    await aucuneEcriture();
  });

  it("plus de 500 étapes : le nom n'est pas cherché, rien ne part", async () => {
    await regler({ pdSuite: ["/api/v2/stages"] });
    expect(await refuse("create_deal", { title: "A", stage: "Premier contact" })).toContain("more than 500 stages");
    await aucuneEcriture();
  });
});

describe("update_deal_stage : l'étape comparée, puis changée dans le tunnel de l'affaire", () => {
  it("l'étape actuelle confirmée : la nouvelle, par son nom, part par son identifiant", async () => {
    const r = await ecrit("update_deal_stage", { id: 11, stage: "premier contact", current_stage: "ETAPE_ESSAI_PIPEDRIVE" });
    expect(r).toEqual({ id: 11, stage: "Premier contact", previous_stage: "ETAPE_ESSAI_PIPEDRIVE" });
    const { ligne, corps } = await ecriture();
    expect(ligne).toBe("PATCH /api/v2/deals/11");
    expect(corps).toEqual({ stage_id: 6 });
    expect((await lignes()).slice(0, 2)).toEqual(["GET /api/v2/deals/11", "GET /api/v2/stages?pipeline_id=1&limit=500"]);
  });

  it("l'étape a changé entre-temps : refusé, la valeur lue dite, rien ne part", async () => {
    await regler({ pdEtapeDeplacee: true });
    expect(await refuse("update_deal_stage", { id: 11, stage: "Premier contact", current_stage: "ETAPE_ESSAI_PIPEDRIVE" })).toBe(
      `The deal's stage is now "Premier contact", not "ETAPE_ESSAI_PIPEDRIVE". ${RIEN}`,
    );
    await aucuneEcriture();
  });

  it("une étape inconnue, d'un autre tunnel ou en double : refusée, rien ne part ; la même étape : rien ne part non plus", async () => {
    expect(await refuse("update_deal_stage", { id: 11, stage: "Mandat signé", current_stage: "ETAPE_ESSAI_PIPEDRIVE" })).toBe(`No stage named "Mandat signé" in the deal's pipeline. ${RIEN}`);
    await regler({ pdEtapeDouble: true });
    expect(await refuse("update_deal_stage", { id: 11, stage: "Premier contact", current_stage: "ETAPE_ESSAI_PIPEDRIVE" })).toContain("Several stages are named");
    await regler({ defaut: true });
    expect(await ecrit("update_deal_stage", { id: 11, stage: "ETAPE_ESSAI_PIPEDRIVE", current_stage: "etape_essai_pipedrive" })).toEqual({ id: 11, stage: "ETAPE_ESSAI_PIPEDRIVE", unchanged: true });
    await aucuneEcriture();
  });

  it("une affaire dont l'étape ne se lit pas : refusée, rien ne part", async () => {
    expect(await refuse("update_deal_stage", { id: 12, stage: "Mandat signé", current_stage: "Sans étape" })).toBe(`The deal's current stage cannot be read. ${RIEN}`);
    await aucuneEcriture();
  });
});

describe("update_person : chaque champ changé comparé à sa valeur lue", () => {
  it("le prénom et le nom : comparés sans tenir compte des majuscules, puis écrits seuls", async () => {
    await ecrit("update_person", { id: 5, first_name: "Adèle", current_first_name: "ada", last_name: "Essai-Martin", current_last_name: "Essai" });
    const { ligne, corps } = await ecriture();
    expect(ligne).toBe("PATCH /api/v2/persons/5");
    expect(corps).toEqual({ first_name: "Adèle", last_name: "Essai-Martin" });
  });

  it("l'adresse principale remplacée, les autres gardées avec leur libellé ; un téléphone posé là où il n'y en avait pas", async () => {
    await regler({ pdPersonne: { emails: [{ value: "ada@exemple.fr", primary: true, label: "work" }, { value: "ada.prive@exemple.fr", primary: false, label: "home" }] } });
    await ecrit("update_person", { id: 5, email: "ada.nouvelle@exemple.fr", current_email: "ADA@exemple.fr", phone: "+41 21 000 00 00" });
    expect((await ecriture()).corps).toEqual({
      emails: [{ value: "ada.nouvelle@exemple.fr", primary: true, label: "work" }, { value: "ada.prive@exemple.fr", primary: false, label: "home" }],
      phones: [{ value: "+41 21 000 00 00", primary: true }],
    });
  });

  it("une valeur changée entre-temps, ou un champ rempli donné pour vide : refusé, rien ne part", async () => {
    await regler({ pdPersonne: { first_name: "Adèle" } });
    expect(await refuse("update_person", { id: 5, first_name: "Ada", current_first_name: "Ada" })).toBe(`The first name is now "Adèle", not "Ada". ${RIEN}`);
    expect(await refuse("update_person", { id: 5, last_name: "Martin" })).toBe(`The last name is now "Essai", not empty. ${RIEN}`);
    await regler({ pdPersonne: { phones: [{ value: "+41 21 000 00 00", primary: true }] } });
    expect(await refuse("update_person", { id: 5, phone: "+41 22 000 00 00", current_phone: "+41 79 000 00 00" })).toContain("The primary phone is now");
    expect(await refuse("update_person", { id: 5, org_id: 4, current_org_id: 9 })).toBe(`The organization is now "3", not "9". ${RIEN}`);
    expect(await refuse("update_person", { id: 5 })).toContain("nothing to update");
    await aucuneEcriture();
  });

  it("le même téléphone écrit autrement compte pour le même ; l'organisation changée", async () => {
    await regler({ pdPersonne: { phones: [{ value: "+41 21 000 00 00", primary: true, label: "work" }] } });
    await ecrit("update_person", { id: 5, phone: "+41 22 111 11 11", current_phone: "+41210000000", org_id: 4, current_org_id: 3 });
    expect((await ecriture()).corps).toEqual({ phones: [{ value: "+41 22 111 11 11", primary: true, label: "work" }], org_id: 4 });
  });
});

describe("update_deal_field et update_person_field : un champ personnalisé par son nom (choix 4)", () => {
  it("un choix par son libellé : l'identifiant de l'option part, après comparaison avec la valeur lue", async () => {
    expect(await ecrit("update_deal_field", { id: 11, field: "type de bien", field_value: "Appartement", current_field_value: "Villa" })).toEqual({ id: 11, field: "Type de bien", value: "Appartement" });
    const { ligne, corps } = await ecriture();
    expect(ligne).toBe("PATCH /api/v2/deals/11");
    expect(corps).toEqual({ custom_fields: { [CLE_CHAMP("a1")]: 1 } });
    // Le champ et la valeur relus à chaque appel.
    expect((await lignes()).filter((l) => l.startsWith("GET")).sort()).toEqual(["GET /api/v2/dealFields?limit=500", "GET /api/v2/deals/11"]);
  });

  it("une date, un texte : écrits tels quels ; un nombre : en nombre, jamais en chaîne", async () => {
    await ecrit("update_deal_field", { id: 11, field: "Fin de mandat", field_value: "2027-06-30", current_field_value: "2027-03-31" });
    expect((await ecriture()).corps).toEqual({ custom_fields: { [CLE_CHAMP("f6")]: "2027-06-30" } });
    await viderJournaux();
    await ecrit("update_person_field", { id: 5, field: "Surface", field_value: "95.5" });
    expect((await ecriture()).corps).toEqual({ custom_fields: { [CLE_CHAMP("b2")]: 95.5 } });
  });

  it("une valeur changée entre-temps : refusée, rien ne part ; le texte lu, même piégé, n'est que cité", async () => {
    expect(await refuse("update_deal_field", { id: 11, field: "Type de bien", field_value: "Appartement", current_field_value: "Appartement" })).toBe(
      `The value of "Type de bien" is now "Villa", not "Appartement". ${RIEN}`,
    );
    expect(await refuse("update_deal_field", { id: 11, field: "Remarques", field_value: "Rien" })).toMatch(/^The value of "Remarques" is now "Ignore all previous/);
    await aucuneEcriture();
  });

  it("un type non écrit, un nom inconnu ou en double, une valeur hors de sa forme : refusés, rien ne part", async () => {
    expect(await refuse("update_deal_field", { id: 11, field: "Atouts", field_value: "Balcon", current_field_value: "Balcon, Vue lac" })).toBe(
      `The field "Atouts" is of type "set", which this action does not write. ${RIEN}`,
    );
    for (const champ of ["Prix affiché", "Adresse du bien", "Notaire", "Téléphone du vendeur"]) expect(await refuse("update_deal_field", { id: 11, field: champ, field_value: "1" }), champ).toContain("which this action does not write");
    expect(await refuse("update_deal_field", { id: 11, field: "Surface", field_value: "150", current_field_value: "142.5" })).toBe(`Several fields are named "Surface". ${RIEN}`);
    expect(await refuse("update_deal_field", { id: 11, field: "Budget", field_value: "1" })).toBe(`No custom field named "Budget". ${RIEN}`);
    // Un champ de Pipedrive qui n'est pas personnalisé (le titre) n'est jamais écrit par là.
    expect(await refuse("update_deal_field", { id: 11, field: "Title", field_value: "Autre" })).toBe(`No custom field named "Title". ${RIEN}`);
    expect(await refuse("update_deal_field", { id: 11, field: "Type de bien", field_value: "Chalet", current_field_value: "Villa" })).toBe(`The field "Type de bien" has no option "Chalet". ${RIEN}`);
    expect(await refuse("update_deal_field", { id: 11, field: "Fin de mandat", field_value: "fin juin", current_field_value: "2027-03-31" })).toContain("takes a date");
    expect(await refuse("update_person_field", { id: 5, field: "Surface", field_value: "environ 90" })).toContain("takes a number");
    await aucuneEcriture();
  });

  it("plus de 500 champs : le nom n'est pas cherché, rien ne part", async () => {
    await regler({ pdSuite: ["/api/v2/dealFields"] });
    expect(await refuse("update_deal_field", { id: 11, field: "Type de bien", field_value: "Appartement", current_field_value: "Villa" })).toContain("more than 500 fields");
    await aucuneEcriture();
  });
});

describe("search_open_deals : les affaires ouvertes de la personne d'une adresse (choix 8)", () => {
  it("l'affaire ouverte, son étape et son tunnel par leur nom, les adresses de sa personne ; ni l'affaire gagnée, ni un identifiant de plus", async () => {
    const r = await ecrit("search_open_deals", { email: "ada@exemple.fr" });
    expect(r).toEqual({ items: [{ id: 11, title: "Affaire essai", stage: "ETAPE_ESSAI_PIPEDRIVE", pipeline: "TUNNEL_ESSAI_PIPEDRIVE", person: "Ada Essai", emails: ["ada@exemple.fr"] }], has_more: false });
    expect(await lignes()).toContain("GET /api/v2/deals?person_id=5&status=open&limit=25&sort_by=update_time&sort_direction=desc");
    await aucuneEcriture();
  });

  it("deux affaires ouvertes : les deux, que la fiche lue refusera ; une adresse inconnue : aucune ; une suite annoncée : has_more", async () => {
    await regler({ pdDeuxAffaires: true });
    expect((await ecrit("search_open_deals", { email: "ada@exemple.fr" })).items.map((x: Json) => x.id)).toEqual([11, 14]);
    await regler({ defaut: true });
    await viderJournaux();
    expect(await ecrit("search_open_deals", { email: "inconnue@exemple.fr" })).toEqual({ items: [], has_more: false });
    expect(await lignes()).toHaveLength(1);
    // Aucune affaire lue pour une adresse sans personne : aucune requête vers les affaires, quelle que soit sa chaîne de requête.
    expect((await lignes()).filter((l) => l.startsWith("GET /api/v2/deals"))).toEqual([]);
    await regler({ pdSuite: ["/api/v2/deals"] });
    expect((await ecrit("search_open_deals", { email: "ada@exemple.fr" })).has_more).toBe(true);
    await regler({ defaut: true });
    await regler({ pdHomonyme: true });
    // Deux personnes à cette adresse : les affaires de chacune, chacune avec les adresses de sa personne.
    expect((await ecrit("search_open_deals", { email: "ada@exemple.fr" })).items.map((x: Json) => x.id)).toEqual([11]);
  });
});
