// Les actions du système de l'agence : les recherches des clients, les notes, les annonces et leurs médias. Un champ du sas est
// simple (commun/outils-gardes.ts, schemaPropre : trente champs, aucun objet dans un objet) ; les objets du service sont donc
// aplatis (« client_nom », « fr_titre »), et recomposés ici d'après `vers`. Un champ non donné ne part pas ; false, 0 et une
// liste vide, donnés, partent. Les noms des recherches, des notes et des groupes sortent à côté de leurs identifiants, à la
// forme que lit src/titulaire/noms-vus.ts : la carte « À valider » les montre. Les photos d'une annonce sont
// déposées une par une avant leur écriture (src/client.ts, deposer). Les accès aux sites de l'agence n'y sont pas.

import { RienEnvoye } from "../../../src/moteur";
import { type Cle, ecrire, lire, objet, type Objet, Refuses } from "./client";

type Contexte = { auth: { props: Cle }; propsValue?: Objet; oui?: string };
type Type = "SHORT_TEXT" | "LONG_TEXT" | "NUMBER" | "CHECKBOX" | "ARRAY" | "STATIC_DROPDOWN" | "STATIC_MULTI_SELECT_DROPDOWN";
/** Un champ de l'action : sa forme, et où sa valeur va dans les arguments du geste (sous son propre nom sinon). */
type Champ = { type: Type; description?: string; required?: true; valeurs?: readonly string[]; vers?: readonly string[] };
type Champs = Readonly<Record<string, Champ>>;

const texte = (description?: string, vers?: readonly string[]): Champ => ({ type: "SHORT_TEXT", description, vers });
const long = (description?: string, vers?: readonly string[]): Champ => ({ type: "LONG_TEXT", description, vers });
const nombre = (description?: string, vers?: readonly string[]): Champ => ({ type: "NUMBER", description, vers });
const ouiNon = (description?: string, vers?: readonly string[]): Champ => ({ type: "CHECKBOX", description, vers });
const liste = (description?: string, vers?: readonly string[]): Champ => ({ type: "ARRAY", description, vers });
const choix = (valeurs: readonly string[], description?: string, vers?: readonly string[]): Champ => ({ type: "STATIC_DROPDOWN", valeurs, description, vers });
const plusieurs = (valeurs: readonly string[], description?: string, vers?: readonly string[]): Champ => ({ type: "STATIC_MULTI_SELECT_DROPDOWN", valeurs, description, vers });
const requis = (c: Champ): Champ => ({ ...c, required: true });
/** Des champs rangés dans un objet du service, sous leur nom. */
const dans = (ou: string, champs: Champs): Champs => Object.fromEntries(Object.entries(champs).map(([k, c]) => [k, { ...c, vers: [ou, ...(c.vers ?? [k])] }]));
/** Les champs, sans ceux nommés. */
const sauf = (champs: Champs, noms: readonly string[]): Champs => Object.fromEntries(Object.entries(champs).filter(([k]) => !noms.includes(k)));

const MONNAIES = ["CHF", "EUR", "USD", "GBP"];
const PERIODES = ["mois", "semaine", "nuit"];
const TRANSACTIONS = ["vente", "location"];
const STATUTS = ["active", "en_attente", "suspendue", "conclue"];
const ATOUTS = ["vue_lac", "vue_montagne", "piscine", "jardin", "terrasse", "balcon", "ascenseur", "garage", "parking", "cheminee", "cave", "meuble"];

const PAGE = nombre("Page number, 1 by default");
const RECHERCHE = requis(texte("The id of the search, from lister_recherches", ["recherche"]));
const NOTE = requis(texte("The id of the note, from lister_notes", ["note"]));
const GROUPE: Champs = { groupe_id: texte("The id of the group, or groupe_nom, never both", ["groupe"]), groupe_nom: texte("The name of an existing group", ["groupe"]) };
const TEXTE_NOTE = requis(long("10,000 characters at most"));
const VENU_DE = requis(choix(["courtier", "dehors"], "Who said it; set by the program, whatever you write"));

const CLIENT: Champs = dans("client", {
  client_nom: texte("Last name", ["nom"]),
  client_prenom: texte("First name", ["prenom"]),
  client_telephone: texte(undefined, ["telephone"]),
  client_email: texte(undefined, ["email"]),
  client_direct: ouiNon("In direct contact; true clears client_apporteur", ["direct"]),
  client_apporteur: texte("Who referred this client, if not direct", ["apporteur"]),
});
const CRITERES: Champs = dans("criteres", {
  transaction: choix(TRANSACTIONS, "vente: they want to buy; location: to rent"),
  types: plusieurs(["appartement", "villa", "maison", "chalet", "terrain", "immeuble", "hotel", "bureau"]),
  communes: liste("20 at most"),
  quartiers: liste("20 at most"),
  surface_min: nombre("m²"),
  terrain_min: nombre("Plot, m²"),
  chambres_min: nombre("Bedrooms"),
  chambres_max: nombre("Bedrooms"),
  salles_de_bain_min: nombre("Bathrooms"),
  budget_min: nombre(),
  budget_ideal: nombre(),
  budget_max: nombre(),
  monnaie: choix(MONNAIES, "CHF by default"),
  periode: choix(PERIODES, "Of a rent only, mois by default"),
  renovation: ouiNon("Ready to renovate"),
  budget_hors_renovation: nombre("Only if renovation is true"),
  budget_renovation: nombre("Only if renovation is true"),
  indispensables: liste("Must-haves, 12 at most, the whole list"),
  redhibitoires: liste("Deal breakers, 12 at most, the whole list"),
  piscine: choix(["piscine", "piscinable"], "An existing pool, or room for one"),
  parking: nombre("Spaces"),
  garage: nombre("Spaces"),
  delai: choix(["immediat", "3_mois", "6_mois", "flexible"]),
  delai_avant: texte("YYYY-MM-DD, only if delai is flexible"),
  financement: choix(["confirme", "a_confirmer"]),
  hors_marche: ouiNon("Accepts off-market properties; false excludes them"),
});
const SUIVI: Champs = dans("suivi", { statut: choix(STATUTS, "active by default"), dernier_contact: texte("YYYY-MM-DD"), relance: texte("YYYY-MM-DD") });

const REFERENCE = requis(texte("The reference of the listing"));
const VERSION = requis(nombre("The version given by lire_annonce"));
const textes = (langue: "fr" | "en", nom: string): Champs =>
  dans(langue, {
    [`${langue}_titre`]: texte(`${nom}, 160 characters`, ["titre"]),
    [`${langue}_accroche`]: texte(`${nom}, 300 characters`, ["accroche"]),
    [`${langue}_description`]: long(`${nom}, 5,000 characters`, ["description"]),
  });
const ANNONCE: Champs = {
  type_bien: choix(["appartement", "maison", "villa", "chalet", "attique", "terrain", "commercial", "autre"]),
  transaction: choix(TRANSACTIONS),
  commune: texte("The town name alone: no street, no postcode"),
  pays: texte("Two capital letters: CH"),
  prix: nombre("An integer; for a location, the rent"),
  monnaie: choix(MONNAIES, "Required with a first price"),
  periode: choix(PERIODES, "Of a rent, required with it; never for a vente"),
  prix_affiche: ouiNon("true: visitors see the price"),
  chambres: nombre("Bedrooms"),
  pieces: nombre("Rooms"),
  salles_de_bain: nombre("Bathrooms"),
  surface: nombre("m²"),
  terrain: nombre("Plot, m²"),
  places_de_parc: nombre("Parking spaces"),
  atouts: plusieurs(ATOUTS, "Empty: none; absent: unknown"),
  ...textes("fr", "In French"),
  ...textes("en", "In English"),
  adresse: texte("The exact address, private"),
};
/** Ce que `effacer` vide d'une annonce : les noms des champs d'ici ; le service écrit « fr.titre ». */
const EFFACER_ANNONCE = plusieurs(
  ["prix", "chambres", "pieces", "salles_de_bain", "surface", "terrain", "places_de_parc", "atouts", "adresse", "fr_titre", "fr_accroche", "fr_description", "en_titre", "en_accroche", "en_description"],
  "The fields to empty; never a given field",
);
const FORME_SEULE = ouiNon("true: only headings and lists, in descriptions whose words do not change");
const RETIRER = ouiNon("true to take it away, without any other field");

/** Le type d'une valeur donnée, avant l'envoi : le service refuserait le reste, et une valeur « false » en texte n'est pas un non. */
const juste = (c: Champ, v: unknown): boolean => {
  if (c.type === "NUMBER") return typeof v === "number" && Number.isFinite(v);
  if (c.type === "CHECKBOX") return typeof v === "boolean";
  if (c.type === "ARRAY" || c.type === "STATIC_MULTI_SELECT_DROPDOWN") return Array.isArray(v) && v.every((x) => typeof x === "string");
  return typeof v === "string";
};

/** Les arguments du geste, recomposés des champs donnés. Un champ obligatoire absent ou d'un autre type : rien ne part. */
function recomposer(champs: Champs, p: Objet): Objet {
  const r: Objet = {};
  const poses = new Set<string>();
  for (const [k, c] of Object.entries(champs)) {
    const v = p[k];
    if (v === undefined || v === null) {
      if (c.required) throw new RienEnvoye(`${k} is required. Nothing was sent.`);
      continue;
    }
    if (!juste(c, v)) throw new RienEnvoye(`${k} has the wrong type. Nothing was sent.`);
    const vers = c.vers ?? [k];
    const ou = vers.join(".");
    if (poses.has(ou)) throw new RienEnvoye(`${k} cannot be given with another field for the same thing. Nothing was sent.`);
    poses.add(ou);
    const o = vers.length > 1 ? ((r[vers[0]] ??= {}) as Objet) : r;
    o[vers[vers.length - 1]] = v;
  }
  return r;
}

const props = (champs: Champs) =>
  Object.fromEntries(
    Object.entries(champs).map(([k, c]) => [
      k,
      { type: c.type, displayName: k, ...(c.description ? { description: c.description } : {}), required: c.required === true, ...(c.valeurs ? { options: { options: c.valeurs.map((value) => ({ label: value, value })) } } : {}) },
    ]),
  );

type Classe = "READ" | "SEARCH" | "WRITE" | "DESTRUCTIVE";
const action = (name: string, classification: Classe, description: string, champs: Champs, faire: (c: Contexte, p: Objet) => Promise<Objet>) => ({
  name,
  displayName: name,
  description,
  props: props(champs),
  audience: "ai",
  classification,
  run: async (ctx: unknown) => faire(ctx as Contexte, (ctx as Contexte).propsValue ?? {}),
});

/** Une lecture : le geste du même nom ; `rendre` met les identifiants et les noms à la forme de noms-vus.ts. */
const lecture = (name: string, description: string, champs: Champs, rendre: (r: Objet, p: Objet) => Objet = (r) => r, classe: "READ" | "SEARCH" = "READ") =>
  action(name, classe, description, champs, async (c, p) => rendre(await lire(c.auth.props, name, recomposer(champs, p)), p));

/** Une écriture : le geste du même nom, ou `geste` ; `avant` ajuste ses arguments. Rendus : l'identifiant, la version, `deja`. */
const ecriture = (name: string, description: string, champs: Champs, d: { detruit?: true; geste?: string; avant?: (args: Objet) => Objet } = {}) =>
  action(name, d.detruit ? "DESTRUCTIVE" : "WRITE", description, champs, async (c, p) => {
    const args = recomposer(champs, p);
    return nommes(await ecrire(c.auth.props, c.oui, d.geste ?? name, d.avant ? d.avant(args) : args), ["recherche", "note", "groupe"]);
  });

const listeDe = (v: unknown): Objet[] => (Array.isArray(v) ? v.map(objet) : []);
/** `{ recherche: "r…" }` devient `{ recherche_id: "r…" }` : un identifiant par objet, sous le nom de ce qu'il désigne. */
const nommes = (o: Objet, noms: readonly string[]): Objet => Object.fromEntries(Object.entries(o).map(([k, v]) => [noms.includes(k) && typeof v === "string" ? `${k}_id` : k, v]));

/** La coupe du service, pour les noms qu'il rend lui-même coupés : le même nom partout, sinon noms-vus.ts n'en garde aucun. */
const couper = (t: string, max: number): string => {
  const signes = [...t];
  return signes.length <= max ? t : `${signes.slice(0, max - 1).join("")}…`;
};
const nomEntier = (c: Objet): string => couper([c.prenom, c.nom].filter((x) => typeof x === "string" && x).join(" "), 60);
/** Le début d'une note, tel que lister_notes le rend (`debut`). */
const debut = (t: string): string => couper(t.replace(/\s+/g, " ").trim(), 90);

const ligneRecherche = (x: Objet): Objet => {
  const { prenom: _prenom, ...reste } = nommes(x, ["recherche"]);
  return { ...reste, nom: nomEntier(x) };
};
/** Les liens d'une note : ses recherches et son groupe, chacun avec son nom. */
const liens = (x: Objet): Objet => ({
  ...(x.recherches !== undefined ? { recherches: listeDe(x.recherches).map((r) => nommes(r, ["recherche"])) } : {}),
  ...(x.groupe !== undefined ? { groupe: nommes(objet(x.groupe), ["groupe"]) } : {}),
});

const RENDRE: Readonly<Record<string, (r: Objet, p: Objet) => Objet>> = {
  lister_recherches: (r) => ({ ...r, recherches: listeDe(r.recherches).map(ligneRecherche) }),
  lire_recherche: (r) => (r.trouve === true ? { ...nommes(r, ["recherche"]), nom: nomEntier(objet(r.client)) } : r),
  lister_notes: (r) => ({
    ...r,
    ...(r.notes !== undefined
      ? {
          notes: listeDe(r.notes).map((n) => {
            const { debut: titre, ...reste } = nommes(n, ["note"]);
            return { ...reste, titre, ...liens(n) };
          }),
        }
      : {}),
    ...(r.groupes !== undefined ? { groupes: listeDe(r.groupes).map((g) => nommes(g, ["groupe"])) } : {}),
  }),
  // Le nom d'une note est son début : connu seulement quand la lecture part de son premier signe.
  lire_note: (r, p) => {
    const premier = objet(listeDe(r.passages)[0]);
    const nom = !p.depuis && !p.signe && premier.sorte === "texte" && typeof premier.texte === "string" ? { titre: debut(premier.texte) } : {};
    return r.trouve === true ? { ...nommes(r, ["note"]), ...nom, ...liens(r) } : r;
  },
  lister_medias: (r) => ({
    ...r,
    ...Object.fromEntries(
      (["photo", "video", "document"] as const).filter((k) => r[`${k}s`] !== undefined).map((k) => [`${k}s`, listeDe(r[`${k}s`]).map(({ fichier, ...x }) => ({ [`${k}_id`]: fichier, ...x }))]),
    ),
  }),
};
const lue = (name: string, description: string, champs: Champs, classe?: "SEARCH") => lecture(name, description, champs, RENDRE[name], classe);

/** Les champs à vider, sous les noms du service : « client_telephone » est « telephone », « fr_titre » est « fr.titre ». */
const effacerDe = (args: Objet, nom: (k: string) => string): Objet => (Array.isArray(args.effacer) ? { ...args, effacer: args.effacer.map((k) => nom(String(k))) } : args);
const deLAnnonce = (args: Objet) => effacerDe(args, (k) => k.replace(/^(fr|en)_/, "$1."));

const CONTROLEE: Champs = {
  reference_bien: texte("The listing to check it in; without it, only the given texts are checked"),
  ...ANNONCE,
  effacer: EFFACER_ANNONCE,
  forme_seule: FORME_SEULE,
  texte: long("Any other text, 5,000 characters"),
  proprietaire_nom: texte("The owner, only with reference_bien", ["proprietaire", "nom"]),
  proprietaire_prenom: texte(undefined, ["proprietaire", "prenom"]),
  proprietaire_adresse: texte(undefined, ["proprietaire", "adresse"]),
  sources: liste("Where the numbers come from, 30,000 characters in all"),
};

export const actions = [
  // Les recherches des clients.
  lue("lister_recherches", "List the broker's client searches, the latest first, without contact details.", { nom: texte("A part of the client's name"), statut: choix(STATUTS), page: PAGE }, "SEARCH"),
  lue("lire_recherche", "Read a client's search: the client, the criteria, the follow-up.", { recherche_id: RECHERCHE }),
  lue("lire_correspondances", "List the agency's properties that match a search, the closest first. a_verifier names the criteria that could not be fully judged.", { recherche_id: RECHERCHE, page: PAGE }, "SEARCH"),
  // Trente champs au plus : les autres critères et les dates du suivi se donnent ensuite (modifier_criteres, modifier_client).
  ecriture(
    "creer_recherche",
    "Record a new client's search. The renovation budgets, delai_avant and the follow-up dates are set afterwards, with modifier_criteres and modifier_client.",
    { ...CLIENT, client_nom: requis(CLIENT.client_nom), ...sauf(CRITERES, ["budget_hors_renovation", "budget_renovation", "delai_avant"]), statut: SUIVI.statut },
    { geste: "enregistrer_recherche" },
  ),
  ecriture(
    "modifier_criteres",
    "Change the criteria of a search. Only the given fields change; a given list replaces the old one.",
    { recherche_id: RECHERCHE, ...CRITERES, effacer: liste("The names of the criteria to empty; never a given field") },
    { geste: "enregistrer_recherche" },
  ),
  ecriture(
    "modifier_client",
    "Change the client or the follow-up of a search. Only the given fields change.",
    { recherche_id: RECHERCHE, ...CLIENT, ...SUIVI, effacer: plusieurs([...Object.keys(CLIENT).filter((k) => k !== "client_nom"), ...Object.keys(SUIVI)], "The fields to empty; never a given field") },
    { geste: "enregistrer_recherche", avant: (args) => effacerDe(args, (k) => k.replace(/^client_/, "")) },
  ),
  ecriture("supprimer_recherche", "Delete a client's search for good. Its notes stay, without this link.", { recherche_id: RECHERCHE }, { detruit: true }),

  // Les notes.
  lue(
    "lister_notes",
    "List the broker's notes, the latest first, with their beginning, and the names of the groups.",
    { bien: texte("The reference of a property"), recherche_id: texte("The id of a search", ["recherche"]), ...GROUPE, corbeille: ouiNon("true: only the notes in the bin"), page: PAGE },
    "SEARCH",
  ),
  lue("lire_note", "Read a note and its additions, each with who said it. suite and suite_signe say where to continue.", {
    note_id: NOTE,
    depuis: nombre("The rank of the first passage, 0 by default; then suite"),
    signe: nombre("Where to continue in this passage: suite_signe, if given"),
  }),
  ecriture("ajouter_note", "Add a note, linked if needed to properties, searches and an existing group.", {
    texte: TEXTE_NOTE,
    venu_de: VENU_DE,
    biens: liste("The references of the properties"),
    recherche_ids: liste("The ids of the searches; 50 links at most with the properties", ["recherches"]),
    ...GROUPE,
  }),
  ecriture("completer_note", "Add a passage to a note. What is already written does not change.", { note_id: NOTE, texte: TEXTE_NOTE, venu_de: VENU_DE }),
  ecriture("ranger_note", "Put a note in an existing group, or take it out of its group with sortir.", { note_id: NOTE, ...GROUPE, sortir: ouiNon("true, and without a group") }),
  ecriture("creer_groupe", "Create a group and put notes in it; they leave their own.", { nom: requis(texte("80 characters at most")), note_ids: requis(liste("The ids of the notes, 1 to 20", ["notes"])) }),
  ecriture("retirer_note", "Put a note in the bin, for thirty days.", { note_id: NOTE }),
  ecriture("restaurer_note", "Take a note out of the bin.", { note_id: NOTE }),

  // Les annonces.
  lue(
    "lister_annonces",
    "List the agency's listings, the broker's own first, with their number.",
    { mots: texte("In the reference, the type, the town and the titles"), commune: texte("The full name of a town"), etat: choix(["publique", "privee", "archivee", "corbeille"]), miennes: ouiNon("true: only the broker's own"), page: PAGE },
    "SEARCH",
  ),
  lue("lire_annonce", "Read a listing, its version and its texts in one language. The address, the owner and the mandate are read with lire_bien_prive.", { reference_bien: REFERENCE, langue: choix(["fr", "en"], "fr by default") }),
  lue("lire_bien_prive", "Read what only the broker of the listing sees: the exact address, the owner, the mandate, and the versions of these two.", { reference_bien: REFERENCE }),
  action(
    "controler_annonce",
    "READ",
    "Check the texts of a listing before they are kept or used; it writes nothing. refus: what the agency system does not accept; a_verifier: what the broker must look at.",
    CONTROLEE,
    async (c, p) => {
      // Des arguments hors du contrat ne passeraient pas non plus à l'écriture : dits comme un refus du contrôle.
      try {
        return await lire(c.auth.props, "controler_annonce", deLAnnonce(recomposer(CONTROLEE, p)));
      } catch (x) {
        if (x instanceof Refuses) return { trouve: false, motif: "arguments_refuses", detail: x.message };
        throw x;
      }
    },
  ),
  ecriture("creer_annonce", "Create a listing, private: no visitor sees it. Without reference_bien, the agency system chooses one.", {
    reference_bien: texte("Optional: capitals, digits and hyphens, like FIC-12; never the street nor the owner"),
    ...ANNONCE,
    type_bien: requis(ANNONCE.type_bien),
    transaction: requis(ANNONCE.transaction),
    commune: requis(ANNONCE.commune),
    pays: requis(ANNONCE.pays),
  }),
  ecriture(
    "modifier_annonce",
    "Change the given fields of a listing, and empty those named in effacer. A public listing changes at once for visitors.",
    { reference_bien: REFERENCE, version: VERSION, ...ANNONCE, effacer: EFFACER_ANNONCE, forme_seule: FORME_SEULE },
    { avant: deLAnnonce },
  ),
  ecriture("masquer_annonce", "masquer true takes the listing off the public site; masquer false makes it public, for all visitors: version is then required, and at least one photo.", {
    reference_bien: REFERENCE,
    masquer: requis(ouiNon("true: private; false: public, seen by all visitors")),
    version: nombre("Required if masquer is false: the version given by lire_annonce"),
  }),
  ecriture("archiver_annonce", "Archive a listing, or take it out of the archives with archiver false: it is then private.", { reference_bien: REFERENCE, archiver: requis(ouiNon()) }),
  ecriture("supprimer_annonce", "Put a listing in the bin for thirty days, then its content is erased. supprimer false takes it out, private.", { reference_bien: REFERENCE, supprimer: requis(ouiNon()) }),
  ecriture(
    "enregistrer_proprietaire",
    "Record the owner of the property, in place of the whole old record, or take it away with retirer.",
    {
      reference_bien: REFERENCE,
      version: requis(nombre("version_proprietaire, given by lire_bien_prive")),
      ...dans("proprietaire", {
        proprietaire_nom: texte("Last name, required for a record", ["nom"]),
        proprietaire_prenom: texte("First name", ["prenom"]),
        proprietaire_telephone: texte(undefined, ["telephone"]),
        proprietaire_email: texte(undefined, ["email"]),
        proprietaire_adresse: texte("Their own address", ["adresse"]),
      }),
      retirer: RETIRER,
    },
    { detruit: true },
  ),
  ecriture(
    "enregistrer_mandat",
    "Record the mandate of the property, in place of the whole old one, or take it away with retirer.",
    {
      reference_bien: REFERENCE,
      version: requis(nombre("version_mandat, given by lire_bien_prive")),
      ...dans("mandat", {
        mandat_mode: choix(["direct", "partage"], "Required for a record", ["mode"]),
        mandat_agence: texte("Shared mandate only", ["agence"]),
        mandat_agent: texte("Shared mandate only", ["agent"]),
        mandat_contact: texte("Shared mandate only", ["contact"]),
      }),
      retirer: RETIRER,
    },
    { detruit: true },
  ),

  // Leurs médias.
  lue("lister_medias", "List the photos, videos and documents of a listing, in their order; the first photo is the cover.", { reference_bien: REFERENCE }),
  ecriture("ajouter_photos", "Add photos the user attached to this conversation to a listing, after those it already has.", { reference_bien: REFERENCE, photos: requis(liste("The ids of the attached photos, in order, 20 at most", ["fichiers"])) }),
  ecriture("ordonner_photos", "Put the named photos first, in this order; the others follow. The first is the cover.", { reference_bien: REFERENCE, version: VERSION, photo_ids: requis(liste("The ids of the photos, from lister_medias", ["photos"])) }),
  ecriture("retirer_photos", "Take photos off a listing and erase them for good.", { reference_bien: REFERENCE, photo_ids: requis(liste("The ids of the photos, from lister_medias", ["photos"])) }, { detruit: true }),
  ecriture("retirer_document", "Take a document off a listing and erase it for good.", { reference_bien: REFERENCE, document_id: requis(texte("From lister_medias", ["document"])) }, { detruit: true }),
  ecriture("ajouter_video", "Add a video to a listing by its public https link.", { reference_bien: REFERENCE, lien: requis(texte("500 characters at most")), titre: texte("In French, 100 characters"), titre_en: texte("In English, 100 characters") }),
  ecriture("retirer_video", "Take a video off a listing and erase it for good.", { reference_bien: REFERENCE, video_id: requis(texte("From lister_medias", ["video"])) }, { detruit: true }),
];
