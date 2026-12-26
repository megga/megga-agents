import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { POST as retablir } from "@/app/api/clone/groupes/[id]/retablir/route";
import { DELETE as dissocier, PUT as modifier } from "@/app/api/clone/groupes/[id]/route";
import { PUT as ranger } from "@/app/api/clone/groupes/membres/route";
import { GET as lister, POST as creer } from "@/app/api/clone/groupes/route";
import { oublierSessions } from "@/lib/clone";
import { creationDe, dissocieDe, groupesDe, modificationDe, NOM_GROUPE_MAX, rangementDe, retablissementDe } from "@/lib/clone-groupes";
import { TC } from "@/lib/textes-clone";

// Les groupes d'agents (lot M2 de la barre) : la relecture de ce que la porte rend et de ce que le navigateur envoie, champ par
// champ, et les routes de la console. La porte est simulée (comme dans clone-agents.test.ts).

const etat = vi.hoisted(() => ({ titulaire: "t_essai" as string | null, exige: false }));
vi.mock("@/lib/auth", () => ({
  sessionDe: async () => (etat.titulaire ? { user: { id: "u1" }, session: {} } : null),
  facteursDe: async () => ({}),
}));
vi.mock("@/lib/base", () => ({ pret: async () => ({}) }));
vi.mock("@/lib/clone", async (original) => ({
  ...(await original<typeof import("@/lib/clone")>()),
  cloneDe: async () => (etat.titulaire ? { titulaire: etat.titulaire, zone: "europe" } : undefined),
  facteurExige: async () => etat.exige,
}));
vi.mock("next/server", async (original) => ({ ...(await original<typeof import("next/server")>()), connection: async () => {} }));

const porte = { appels: [] as { methode: string; chemin: string; corps?: unknown }[], statut: 200, reponse: {} as unknown };

beforeEach(() => {
  oublierSessions();
  etat.titulaire = "t_essai";
  etat.exige = false;
  porte.appels.length = 0;
  porte.statut = 200;
  porte.reponse = { groupes: [] };
  vi.stubEnv("CLONE_URL", "http://porte.test");
  vi.stubEnv("CLONE_JETON", "jeton-de-la-console-des-essais-32-caracteres-au-moins");
  vi.stubEnv("BETTER_AUTH_URL", "https://console.megga.ai");
  vi.stubEnv("APP_URL", "https://app.megga.ai");
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string, init: RequestInit = {}) => {
      const u = new URL(url);
      if (u.pathname === "/interne/session") return Response.json({ jeton: "session-porte" });
      porte.appels.push({ methode: init.method ?? "GET", chemin: u.pathname, corps: init.body ? JSON.parse(String(init.body)) : undefined });
      return Response.json(porte.reponse, { status: porte.statut });
    }),
  );
});
afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

const requete = (methode: string, corps?: unknown, origine = "https://app.megga.ai", compte = "u1") =>
  new Request("https://app.megga.ai/api/clone/groupes", {
    method: methode,
    headers: { "content-type": "application/json", origin: origine, "x-megga-compte": compte },
    body: corps === undefined ? undefined : JSON.stringify(corps),
  });
const params = (id: string) => ({ params: Promise.resolve({ id }) });
const VENTES = { id: 3, nom: "Ventes", membres: [{ agent: 4 }, { agent: 2 }] };
const ANNULER = { nom: "Ventes", rang: 1, membres: [{ agent: 4 }] };
const LONG = "é".repeat(NOM_GROUPE_MAX + 1);
/** Le drapeau noir suivi des étiquettes d'une région : « gbsct », l'Écosse. */
const drapeau = (region: string) => `🏴${[...region].map((x) => String.fromCodePoint(0xe0000 + x.charCodeAt(0))).join("")}\u{e007f}`;
// Les mêmes noms dans les essais du moteur (clone/test/groupes.test.ts) : gardés entiers, puis nettoyés.
const EMOJIS = ["👩\u200d💻 Dev", ...["gbeng", "gbsct", "gbwls"].map(drapeau), "👨\u200d👩\u200d👧 Famille", "👨🏽\u200d👩🏽\u200d👧🏽", "❤\ufe0f", "👩🏽\u200d⚕\ufe0f", "❤\ufe0e\u200d🔥\ufe0e", "\u{1f937}\u200d\u2642", "❤\u200d🔥 Feu", "#\ufe0f\u20e3*\ufe0f\u20e31\ufe0f\u20e3"];
const NETTOYES = [
  ...[..."\u0007\u115f\u1160\u200c\u2800\u3164\uffa0\ufff9\ud83d"].map((x) => [`Ven${x}tes`, "Ven tes"]),
  ["\u3164Paie\u2800\ufe0f", "Paie"], ["Paie \u034f\u{e0100} RH", "Paie RH"], ["葛\u{e0100}城市", "葛城市"], ["👩\u200dDev", "👩Dev"], ["a\u200b\u0301", "\u00e1"], ["1\ufe0f", "1"], [drapeau("ustx"), "🏴"],
  ["L’équipe d‘Anne ʼ", "L'équipe d'Anne '"], ["Ventes\u3164", "Ventes"],
];

describe("ce que la porte rend", () => {
  it("ne garde que les champs de l'écran, dans l'ordre", () => {
    expect(groupesDe({ groupes: [{ ...VENTES, nom_c: "secret" }, { id: 1, nom: "Vide", membres: [] }], autre: 1 })).toEqual([VENTES, { id: 1, nom: "Vide", membres: [] }]);
    expect(dissocieDe({ dissocie: { ...VENTES, rang: 0, autre: 1 } })).toEqual({ ...VENTES, rang: 0 });
  });

  it("relit à l'identique un nom gardé par la porte", () => {
    for (const nom of [...EMOJIS, ...NETTOYES.map(([, garde]) => garde), "🎉".repeat(NOM_GROUPE_MAX), "\u1ec7".repeat(NOM_GROUPE_MAX)]) expect(groupesDe({ groupes: [{ ...VENTES, nom }] }), nom).toEqual([{ ...VENTES, nom }]);
  });

  it("refuse une liste ou un groupe parti qui ne se lit pas en entier", () => {
    for (const g of [null, { ...VENTES, id: 0 }, { ...VENTES, id: "3" }, { ...VENTES, nom: " " }, { ...VENTES, nom: LONG }, { ...VENTES, membres: null }, { ...VENTES, membres: [{ agent: "4" }] }, { ...VENTES, membres: [{ agent: 4 }, { agent: 4 }] }]) {
      expect(groupesDe({ groupes: [VENTES, g] }), JSON.stringify(g)).toBeNull();
      expect(dissocieDe({ dissocie: g && { ...g, rang: 0 } }), JSON.stringify(g)).toBeNull();
    }
    for (const v of [null, [], [VENTES], {}, { groupes: {} }, { groupes: Array(101).fill(VENTES) }]) expect(groupesDe(v)).toBeNull();
    for (const rang of [undefined, -1, 0.5, "1", 201]) expect(dissocieDe({ dissocie: { ...VENTES, rang } }), String(rang)).toBeNull();
  });
});

describe("ce que le navigateur envoie", () => {
  it("une création : un nom d'une ligne, des membres ou aucun", () => {
    expect(creationDe({ nom: "  Mon\n activité " })).toEqual({ nom: "Mon activité" });
    expect(creationDe({ nom: "Ventes", membres: [{ agent: 2 }, { agent: 4 }] })).toEqual({ nom: "Ventes", membres: [{ agent: 2 }, { agent: 4 }] });
    for (const nom of [undefined, null, 3, "", " \u200b ", LONG]) expect(creationDe({ nom }), String(nom)).toEqual({ champ: "nom" });
    for (const membres of [null, {}, [2], [{ agent: 0 }], [{ agent: "2" }], [{ conversation: 2 }], [{ agent: 2, conversation: 3 }], [{ agent: 2 }, { agent: 2 }], Array.from({ length: 101 }, (_, i) => ({ agent: i + 2 }))])
      expect(creationDe({ nom: "Ventes", membres }), JSON.stringify(membres).slice(0, 60)).toEqual({ champ: "membres" });
    for (const v of [null, [], "Ventes", { nom: "Ventes", couleur: "bleu" }]) expect(creationDe(v)).toEqual({ champ: "corps" });
  });

  it("un nom garde ses émojis composés entiers ; ce qui se lit comme un blanc devient une espace, ce qui n'a pas de largeur s'en va", () => {
    for (const nom of EMOJIS) expect(creationDe({ nom }), nom).toEqual({ nom });
    for (const [nom, garde] of NETTOYES) expect(creationDe({ nom }), JSON.stringify(nom)).toEqual({ nom: garde });
    for (const nom of ["\u3164", "\u2800 \ufe0f", "\ud83d", "\u{e0067}"]) expect(creationDe({ nom }), JSON.stringify(nom)).toEqual({ champ: "nom" });
  });

  it("un texte trop long est refusé avant d'être nettoyé ; un nom dont les lettres sont décomposées ne l'est pas", () => {
    expect(creationDe({ nom: "e\u0323\u0302".repeat(NOM_GROUPE_MAX) })).toEqual({ nom: "\u1ec7".repeat(NOM_GROUPE_MAX) });
    expect(creationDe({ nom: "Ventes".padEnd(6 * NOM_GROUPE_MAX) })).toEqual({ nom: "Ventes" });
    expect(creationDe({ nom: "Ventes".padEnd(6 * NOM_GROUPE_MAX + 1) })).toEqual({ champ: "nom" });
  });

  it("une modification : un nom, une place en haut ou en bas, au moins un", () => {
    expect(modificationDe({ nom: "Ventes", place: "haut" })).toEqual({ nom: "Ventes", place: "haut" });
    expect(modificationDe({ place: "bas" })).toEqual({ place: "bas" });
    for (const place of [null, "milieu", { avant: { agent: 2 } }]) expect(modificationDe({ place }), JSON.stringify(place)).toEqual({ champ: "place" });
    expect(modificationDe({ nom: null, place: "bas" })).toEqual({ champ: "nom" });
    for (const v of [null, {}, { membres: [] }, { nom: "Ventes", rang: 1 }]) expect(modificationDe(v)).toEqual({ champ: "corps" });
  });

  it("un rangement : des membres, un groupe ou null, une place ; un groupe ou une place au moins", () => {
    const membres = [{ agent: 2 }];
    for (const r of [{ membres, groupe: 3 }, { membres, groupe: null }, { membres, place: "haut" }, { membres, groupe: 3, place: { avant: { agent: 4 } } }, { membres, groupe: 3, place: { apres: { agent: 4 } } }]) expect(rangementDe(r)).toEqual(r);
    expect(rangementDe({ membres })).toEqual({ champ: "place" });
    expect(rangementDe({ groupe: 3 })).toEqual({ champ: "membres" });
    for (const groupe of ["3", 0, 1.5, {}]) expect(rangementDe({ membres, groupe }), String(groupe)).toEqual({ champ: "groupe" });
    for (const place of [null, "milieu", {}, { avant: 4 }, { contre: { agent: 4 } }, { avant: { agent: 4 }, apres: { agent: 4 } }]) expect(rangementDe({ membres, groupe: 3, place }), JSON.stringify(place)).toEqual({ champ: "place" });
  });

  it("une annulation : le nom, le rang et les membres, tous les trois", () => {
    for (const r of [ANNULER, { ...ANNULER, rang: 200 }]) expect(retablissementDe(r)).toEqual(r);
    for (const champ of ["nom", "rang", "membres"] as const) expect(retablissementDe({ ...ANNULER, [champ]: undefined })).toEqual({ champ });
    for (const rang of [null, "1", -1, 0.5, 201, 1e9]) expect(retablissementDe({ ...ANNULER, rang }), String(rang)).toEqual({ champ: "rang" });
    expect(retablissementDe({ ...ANNULER, id: 3 })).toEqual({ champ: "corps" });
  });
});

describe("api/clone/groupes", () => {
  const ecritures = (r: (methode: string, corps?: unknown) => Request) => [
    creer(r("POST", { nom: "Ventes" })),
    ranger(r("PUT", { membres: [{ agent: 2 }], groupe: 3 })),
    modifier(r("PUT", { nom: "Ventes" }), params("3")),
    dissocier(r("DELETE"), params("3")),
    retablir(r("POST", ANNULER), params("3")),
  ];

  it("chaque route part à la porte, relue, et rend la liste relue", async () => {
    porte.reponse = { groupes: [{ ...VENTES, nom_c: "secret" }], dissocie: { ...VENTES, id: 5, rang: 0 } };
    const liste = { groupes: [VENTES] };
    const r = await Promise.all([lister(requete("GET")), ...ecritures(requete)]);
    expect(r.map((x) => x.status)).toEqual([200, 201, 200, 200, 200, 200]);
    expect(await Promise.all(r.map((x) => x.json()))).toEqual([liste, liste, liste, liste, { ...liste, dissocie: { ...VENTES, id: 5, rang: 0 } }, liste]);
    expect(porte.appels).toHaveLength(6);
    for (const a of [
      { methode: "GET", chemin: "/groupes", corps: undefined },
      { methode: "POST", chemin: "/groupes", corps: { nom: "Ventes" } },
      { methode: "PUT", chemin: "/groupes/membres", corps: { membres: [{ agent: 2 }], groupe: 3 } },
      { methode: "PUT", chemin: "/groupes/3", corps: { nom: "Ventes" } },
      { methode: "DELETE", chemin: "/groupes/3", corps: undefined },
      { methode: "POST", chemin: "/groupes/3/retablir", corps: ANNULER },
    ])
      expect(porte.appels).toContainEqual(a);
  });

  it("rien ne part sans session (401), sans le second facteur que le clone exige (401), d'un autre compte (401), d'une autre origine (403), à une adresse douteuse (404)", async () => {
    const statuts = async (l: Promise<Response>[]) => (await Promise.all(l)).map((x) => x.status);
    expect(await statuts(ecritures((m, c) => requete(m, c, "https://ailleurs.test")))).toEqual([403, 403, 403, 403, 403]);
    expect(await statuts([lister(requete("GET", undefined, undefined, "u2")), ...ecritures((m, c) => requete(m, c, undefined, "u2"))])).toEqual([401, 401, 401, 401, 401, 401]);
    for (const id of ["0", "03", "x", "membres"]) expect(await statuts([modifier(requete("PUT", { nom: "Ventes" }), params(id)), dissocier(requete("DELETE"), params(id)), retablir(requete("POST", ANNULER), params(id))]), id).toEqual([404, 404, 404]);
    etat.exige = true;
    expect(await statuts([lister(requete("GET")), ...ecritures(requete)])).toEqual([401, 401, 401, 401, 401, 401]);
    etat.exige = false;
    etat.titulaire = null;
    expect(await statuts([lister(requete("GET")), ...ecritures(requete)])).toEqual([401, 401, 401, 401, 401, 401]);
    expect(porte.appels).toHaveLength(0);
  });

  it("un champ douteux est refusé avant la porte, avec un texte général", async () => {
    for (const [r, champ] of [
      [await creer(requete("POST", { nom: "" })), "nom"],
      [await ranger(requete("PUT", { membres: [{ agent: 2 }] })), "place"],
      [await modifier(requete("PUT", {}), params("3")), "corps"],
      [await retablir(requete("POST", { ...ANNULER, rang: -1 }), params("3")), "rang"],
    ] as const) {
      expect(r.status).toBe(400);
      expect(await r.json()).toEqual({ erreur: TC.erreurChamps, champ });
    }
    expect(porte.appels).toHaveLength(0);
  });

  it("un nom pris rend le groupe qui le porte ; jamais le texte de la porte", async () => {
    porte.statut = 409;
    for (const [groupe, attendu] of [[7, 7], ["archives", "archives"], ["autre", undefined], [-1, undefined]] as const) {
      porte.reponse = { erreur: "nom déjà pris", champ: "nom", groupe };
      const r = await creer(requete("POST", { nom: "Ventes" }));
      expect(r.status).toBe(409);
      expect(await r.json()).toEqual({ erreur: TC.erreurGenerale, champ: "nom", ...(attendu && { groupe: attendu }) });
    }
    porte.reponse = { erreur: "trop de groupes", champ: "groupes" };
    expect(await (await creer(requete("POST", { nom: "Ventes" }))).json()).toEqual({ erreur: TC.erreurGenerale, champ: "groupes" });
  });

  it("un refus 400 ou 404 de la porte nomme son champ, s'il est de ceux des groupes", async () => {
    for (const [statut, erreur] of [[400, TC.erreurChamps], [404, TC.erreurGenerale]] as const)
      for (const [champ, transmis] of [...["nom", "membres", "groupe", "place", "rang", "id"].map((c) => [c, true] as const), ["prenom", false], ["couleur", false], [undefined, false]] as const) {
        porte.statut = statut;
        porte.reponse = { erreur: "détail interne", champ };
        const r = await modifier(requete("PUT", { nom: "Ventes" }), params("3"));
        expect(r.status, `${statut} ${champ}`).toBe(statut);
        expect(await r.json(), `${statut} ${champ}`).toEqual({ erreur, ...(transmis && { champ }) });
      }
  });

  it("les autres refus de la porte, au plus juste ; une réponse illisible n'arrive pas au navigateur (502)", async () => {
    for (const [statut, attendu, rendu] of [[400, 400, { erreur: TC.erreurChamps, champ: "nom" }], [401, 401, { erreur: TC.erreurGenerale }], [404, 404, { erreur: TC.erreurGenerale, champ: "nom" }], [500, 503, { erreur: TC.erreurGenerale }]] as const) {
      porte.statut = statut;
      porte.reponse = { erreur: "détail interne", champ: "nom" };
      oublierSessions();
      const r = await modifier(requete("PUT", { nom: "Ventes" }), params("3"));
      expect(r.status, String(statut)).toBe(attendu);
      expect(await r.json()).toEqual(rendu);
    }
    porte.statut = 200;
    porte.reponse = { ok: true };
    expect((await lister(requete("GET"))).status).toBe(502);
    porte.reponse = { groupes: [] };
    expect((await dissocier(requete("DELETE"), params("3"))).status).toBe(502);
  });
});
