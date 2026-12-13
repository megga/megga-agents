// Les six actions de Pipedrive (lot P1) : quatre lectures, deux écritures, en API v2. Des objets simples, à la forme que le
// moteur lit (applications/src/moteur.ts, Integration). Aucune suppression, aucune fusion, aucun appel libre. Chaque
// lecture rend une liste fermée de champs : jamais les champs personnalisés du compte (des clés de 40 caractères).

import { donnees, pipedrive } from "./client";

type Contexte = { auth: { secret_text: string }; propsValue: Record<string, unknown> };
type Objet = Record<string, unknown>;

const objet = (v: unknown): Objet => (v && typeof v === "object" && !Array.isArray(v) ? (v as Objet) : {});
const liste = (v: unknown): unknown[] => (Array.isArray(v) ? v : []);
const texte = (v: unknown) => (typeof v === "string" ? v.trim() : "");
/** Les seuls champs nommés d'un objet, ceux qu'il porte. */
const garder = (o: Objet, champs: readonly string[]): Objet => Object.fromEntries(champs.filter((k) => o[k] !== undefined).map((k) => [k, o[k]]));

/** Une action telle que le moteur l'attend : faite pour un agent, classée, sa description en anglais. */
const action = (name: string, classification: "READ" | "SEARCH" | "WRITE", description: string, props: Record<string, { type: string; displayName: string; description?: string; required?: boolean }>, faire: (jeton: string, p: Record<string, unknown>) => Promise<unknown>) => ({
  name,
  displayName: name,
  description,
  props,
  audience: "ai",
  classification,
  run: (ctx: unknown) => faire((ctx as Contexte).auth.secret_text, (ctx as Contexte).propsValue ?? {}),
});

/**
 * Les étapes : leur identifiant, leur nom, leur pipeline. 500 au plus, le maximum d'une page de Pipedrive (100 sans limite
 * dite) : un compte qui en a davantage voit les 500 premières.
 */
async function etapes(jeton: string): Promise<Objet[]> {
  return liste(donnees(await pipedrive(jeton, "GET", "/api/v2/stages?limit=500"))).map((e) => garder(objet(e), ["id", "name", "pipeline_id"]));
}

const AFFAIRE = ["id", "title", "value", "currency", "stage_id", "stage", "pipeline_id", "expected_close_date", "update_time"] as const;
const PERSONNE = ["id", "name", "first_name", "last_name", "emails", "phones", "org_id", "update_time"] as const;
/** Une date seule : AAAA-MM-JJ, et un jour qui existe. */
const DATE = /^\d{4}-\d{2}-\d{2}$/;
function dateVraie(d: string): boolean {
  if (!DATE.test(d)) return false;
  const t = new Date(`${d}T00:00:00Z`);
  return !Number.isNaN(t.getTime()) && t.toISOString().slice(0, 10) === d;
}

/** Les personnes de Pipedrive qui ont exactement cette adresse : la recherche exacte, sur le seul champ de l'adresse. */
async function parAdresse(jeton: string, email: string, limite: number): Promise<unknown[]> {
  const q = new URLSearchParams({ term: email, fields: "email", exact_match: "true", limit: String(limite) });
  return liste(objet(donnees(await pipedrive(jeton, "GET", `/api/v2/persons/search?${q}`))).items);
}

export const actions = [
  action("search_persons", "SEARCH", "Find persons in Pipedrive by exact email address.", { email: { type: "SHORT_TEXT", displayName: "Email", description: "Email address of the person", required: true } }, async (jeton, p) => {
    const email = texte(p.email);
    if (!email) throw new Error("email is required");
    return (await parAdresse(jeton, email, 5)).map((x) => {
      const i = objet(objet(x).item);
      const organisation = objet(i.organization).name;
      return { ...garder(i, ["id", "name", "emails"]), ...(typeof organisation === "string" ? { organization: organisation } : {}) };
    });
  }),
  action("get_person", "READ", "Get one Pipedrive person by ID.", { id: { type: "NUMBER", displayName: "Person ID", description: "ID of the person", required: true } }, async (jeton, p) => {
    // Le moteur a déjà relu l'identifiant (CHAMP_ID) ; ici, un entier positif seulement, écrit en chiffres dans le chemin.
    const id = typeof p.id === "string" && /^\d{1,15}$/.test(p.id) ? Number(p.id) : p.id;
    if (typeof id !== "number" || !Number.isSafeInteger(id) || id <= 0) throw new Error("id must be a positive integer");
    return garder(objet(donnees(await pipedrive(jeton, "GET", `/api/v2/persons/${id}`))), PERSONNE);
  }),
  action(
    "create_person",
    "WRITE",
    "Create a person in Pipedrive with an email address and an optional name. Nothing is created if a person with this email already exists.",
    {
      email: { type: "SHORT_TEXT", displayName: "Email", description: "Email address of the person", required: true },
      first_name: { type: "SHORT_TEXT", displayName: "First name" },
      last_name: { type: "SHORT_TEXT", displayName: "Last name" },
    },
    async (jeton, p) => {
      const email = texte(p.email);
      if (!email) throw new Error("email is required");
      // Pipedrive crée un doublon sans rien dire, là où d'autres CRM refusent l'adresse déjà connue (un conflit, 409). La
      // même conduite ici : l'adresse cherchée d'abord, une lecture, et une personne trouvée arrête tout, avec un 409. Une
      // recherche qui échoue arrête aussi : rien n'est créé sans savoir.
      const trouvees = await parAdresse(jeton, email, 1);
      if (trouvees.length) {
        const deja = objet(objet(trouvees[0]).item).id;
        const id = typeof deja === "number" && Number.isSafeInteger(deja) ? ` (id ${deja})` : "";
        throw Object.assign(new Error(`A person with this email already exists in Pipedrive${id}. Nothing was created.`), { status: 409 });
      }
      // Pipedrive exige un nom : le prénom et le nom, sinon l'adresse.
      const name = [texte(p.first_name), texte(p.last_name)].filter(Boolean).join(" ") || email;
      return garder(objet(donnees(await pipedrive(jeton, "POST", "/api/v2/persons", { name, emails: [{ value: email, primary: true }] }))), PERSONNE);
    },
  ),
  action("list_deals", "READ", "List the 25 most recently updated open deals in Pipedrive, each with its stage name.", {}, async (jeton) => {
    // Les deux lectures en même temps. Les étapes ne servent qu'au nom : sans elles (une erreur, une réponse illisible), les
    // affaires sortent quand même, chacune avec son stage_id.
    const [lues, etapesLues] = await Promise.all([pipedrive(jeton, "GET", "/api/v2/deals?status=open&limit=25&sort_by=update_time&sort_direction=desc"), etapes(jeton).catch(() => [] as Objet[])]);
    const affaires = liste(donnees(lues));
    const noms = new Map(etapesLues.map((e) => [e.id, e.name]));
    // Une étape qui n'est plus dans la liste : l'affaire sort avec son stage_id, sans nom.
    return affaires.map((x) => {
      const a = objet(x);
      const stage = noms.get(a.stage_id);
      return garder({ ...a, stage: typeof stage === "string" ? stage : undefined }, AFFAIRE);
    });
  }),
  action("list_stages", "READ", "List the deal stages of the Pipedrive pipelines.", {}, async (jeton) => etapes(jeton)),
  action(
    "create_activity",
    "WRITE",
    "Create a task in Pipedrive with a subject, a due date and an optional note.",
    {
      subject: { type: "SHORT_TEXT", displayName: "Subject", description: "Subject of the task", required: true },
      note: { type: "LONG_TEXT", displayName: "Note" },
      due_date: { type: "SHORT_TEXT", displayName: "Due date", description: "Due date, YYYY-MM-DD", required: true },
    },
    async (jeton, p) => {
      // La date seule : les dix premiers signes. Aucune heure ne part.
      const due_date = texte(p.due_date).slice(0, 10);
      if (!dateVraie(due_date)) throw new Error("due_date must be YYYY-MM-DD");
      const subject = texte(p.subject);
      if (!subject) throw new Error("subject is required");
      const note = texte(p.note);
      const corps = { subject, ...(note ? { note } : {}), due_date, type: "task" };
      return garder(objet(donnees(await pipedrive(jeton, "POST", "/api/v2/activities", corps))), ["id", "subject", "note", "due_date", "type"]);
    },
  ),
];
