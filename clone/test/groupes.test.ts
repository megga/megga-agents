// Les groupes d'agents (lot M2 de la barre) : la migration 39 (src/titulaire/schema.ts), les six routes de la porte
// (src/index.ts), leurs écritures (src/titulaire/groupes.ts) et leur file à part (instance.ts, ecrireGroupes). Les agents y
// entrent et en sortent par ces routes seulement ; un agent supprimé ou un compte effacé pendant qu'un nom se chiffre ne laisse
// jamais une place orpheline.

import { env, runInDurableObject, SELF } from "cloudflare:test";
import { beforeEach, describe, expect, it } from "vitest";
import { instanceDe } from "../src/porte/instances";
import { AGENTS_MAX } from "../src/titulaire/agents";
import { GROUPES_MAX, NOM_GROUPE_MAX } from "../src/titulaire/groupes";
import type { Magasin as VraiMagasin } from "../src/titulaire/magasin";
import { SECRET as REFUS_SECRET } from "../src/titulaire/onboarding";
import { INDEX, MIGRATIONS, PREUVES, SCHEMA, VERSION_SCHEMA } from "../src/titulaire/schema";
import { appel, inscrire, toutDechiffre, viderJournaux } from "./c3-outils";

type Json = Record<string, any>;
type Instance = {
  m: VraiMagasin;
  creerAgent(c: Json): Promise<Json>;
  supprimerAgent(id: number): Promise<Json>;
  creerGroupe(c: Json): Promise<Json>;
  modifierGroupe(id: number, c: Json): Promise<Json>;
  dissocierGroupe(id: number): Promise<Json>;
  effacer(): Promise<Json>;
  migrer(): void;
};

const dans = async <T>(titulaire: string, f: (o: Instance) => Promise<T>): Promise<T> => runInDurableObject(await instanceDe(env, titulaire, "europe"), async (o) => f(o as unknown as Instance));
const lignes = (titulaire: string, q: string, ...p: (string | number)[]) => dans(titulaire, async ({ m }) => m.sql(q, ...p) as Json[]);
const places = (titulaire: string) => lignes(titulaire, "SELECT genre, ref, groupe, rang FROM places ORDER BY genre, ref");
const membres = (...ids: number[]) => ids.map((agent) => ({ agent }));
/** Le drapeau noir suivi des étiquettes d'une région : « gbsct », l'Écosse. */
const drapeau = (region: string) => `🏴${[...region].map((x) => String.fromCodePoint(0xe0000 + x.charCodeAt(0))).join("")}\u{e007f}`;

/** Un titulaire et `n` agents, numérotés à partir de 2. */
async function equipe(courriel: string, n = 3) {
  const t = await inscrire(courriel);
  await dans(t.titulaire, async (o) => {
    for (let i = 0; i < n; i++) expect(await o.creerAgent({ prenom: "Margaux", specialite: { libre: "Assistante" } })).toHaveProperty("agent");
  });
  return t;
}
const creer = (jeton: string, nom: unknown, ...ids: number[]) => appel("/groupes", jeton, ids.length ? { nom, membres: membres(...ids) } : { nom });
const ranger = (jeton: string, corps: Json) => appel("/groupes/membres", jeton, corps, "PUT");
const modifier = (jeton: string, id: number, corps: Json) => appel(`/groupes/${id}`, jeton, corps, "PUT");
const dissocier = (jeton: string, id: number) => appel(`/groupes/${id}`, jeton, undefined, "DELETE");
const retablir = (jeton: string, id: number, corps: Json) => appel(`/groupes/${id}/retablir`, jeton, corps);
/** La liste, en court : [id, nom, membres]. */
const court = (x: Json) => (x.corps.groupes as Json[]).map((g) => [g.id, g.nom, g.membres.map((y: Json) => y.agent)]);
const lus = async (jeton: string) => court(await appel("/groupes", jeton));

/** Juste après le prochain nom chiffré (c) ou déchiffré (d), avant la suite de l'écriture : le geste, une seule fois. */
const pendant = (titulaire: string, methode: "c" | "d", geste: (o: Instance) => Promise<unknown>) =>
  dans(titulaire, async (o) => {
    const m = o.m as unknown as Partial<Record<"c" | "d", (x: string, ou: string) => Promise<string>>>;
    const vrai = m[methode]!.bind(m);
    m[methode] = async (x, ou) => {
      const r = await vrai(x, ou);
      if (ou === "groupes:nom") {
        delete m[methode];
        await geste(o);
      }
      return r;
    };
  });

beforeEach(viderJournaux);

describe("la migration 38 → 39", () => {
  it("une instance née en 38, migrée deux fois, garde tout ; aucun groupe ne naît, ni d'elle ni d'un agent créé", async () => {
    const { jeton, titulaire } = await equipe("groupes-migration@exemple.fr", 1);
    await dans(titulaire, async ({ m }) => {
      m.sql("DROP TABLE places");
      m.sql("DROP TABLE groupes");
      m.sql("UPDATE reglages SET valeur = '38' WHERE cle = 'schema'");
    });
    const tout = async () => {
      const t = await toutDechiffre(titulaire);
      return { ...t, reglages: t.reglages.replace(/^(3[89]|40|41|42|43|44|45)$/m, "") };
    };
    const avant = await tout();
    expect(MIGRATIONS[39]).toEqual([]);
    expect(PREUVES.filter(([v]) => v === 38)).toEqual([]);
    for (let i = 0; i < 2; i++)
      await dans(titulaire, async (o) => {
        o.m.ctx.storage.sql.exec(SCHEMA);
        o.migrer();
        o.m.ctx.storage.sql.exec(INDEX);
      });
    expect(VERSION_SCHEMA).toBe(45);
    expect(await lignes(titulaire, "SELECT valeur FROM reglages WHERE cle = 'schema'")).toEqual([{ valeur: "45" }]);
    expect(await tout()).toEqual({ ...avant, groupes: "", places: "" });
    expect((await appel("/agents", jeton, { prenom: "Léa", specialite: { libre: "Fleuriste" } })).statut).toBe(201);
    expect(await appel("/groupes", jeton)).toEqual({ statut: 200, corps: { groupes: [] } });
    expect(await places(titulaire)).toEqual([]);
  });

  it("la base refuse un type faux, un genre inconnu, un agent à deux places et un groupe dans un groupe", async () => {
    const { titulaire } = await inscrire("groupes-tables@exemple.fr");
    const inserer = (...p: (string | number)[]) =>
      dans(titulaire, async ({ m }) => {
        try {
          m.sql("INSERT INTO places (genre, ref, groupe, rang) VALUES (?, ?, ?, ?)", ...p);
          return "écrit";
        } catch (e) {
          return (e as Error).message;
        }
      });
    expect(await inserer("agent", 2, 1, 0)).toBe("écrit");
    expect(await inserer("agent", 2, 7, 0)).toContain("UNIQUE");
    expect(await inserer("agent", 3, 1, "haut")).toContain("cannot store TEXT value in INTEGER column");
    expect(await inserer("agents", 3, 1, 0)).toContain("CHECK");
    expect(await inserer("groupe", 3, 1, 0)).toContain("CHECK");
    expect((await lignes(titulaire, "SELECT sql FROM sqlite_master WHERE name = 'places'"))[0].sql).toMatch(/STRICT, WITHOUT ROWID$/);
    expect((await lignes(titulaire, "SELECT sql FROM sqlite_master WHERE name = 'groupes'"))[0].sql).toMatch(/STRICT$/);
  });
});

describe("les routes", () => {
  it("POST /groupes : vide en bas, ou avec des membres retirés de leur ancien groupe, juste après celui du premier", async () => {
    const { jeton } = await equipe("groupes-creer@exemple.fr", 4);
    const r = await creer(jeton, "  Mon\u00a0  activité ");
    expect(r).toEqual({ statut: 201, corps: { groupes: [{ id: 1, nom: "Mon activité", membres: [] }] } });
    expect(court(await creer(jeton, "Ventes", 3, 2, 4))).toEqual([[1, "Mon activité", []], [2, "Ventes", [3, 2, 4]]]);
    expect(court(await creer(jeton, "Paie", 5))).toEqual([[1, "Mon activité", []], [2, "Ventes", [3, 2, 4]], [3, "Paie", [5]]]);
    expect(court(await creer(jeton, "Export", 2, 5))).toEqual([[1, "Mon activité", []], [2, "Ventes", [3, 4]], [4, "Export", [2, 5]], [3, "Paie", []]]);
    expect(await lus(jeton)).toEqual([[1, "Mon activité", []], [2, "Ventes", [3, 4]], [4, "Export", [2, 5]], [3, "Paie", []]]);
  });

  it("PUT /groupes/:id : renomme, change la casse de son propre nom, place en haut ou en bas, ou les deux", async () => {
    const { jeton } = await equipe("groupes-modifier@exemple.fr", 1);
    await creer(jeton, "Un", 2);
    await creer(jeton, "Deux");
    await creer(jeton, "Trois");
    expect(court(await modifier(jeton, 1, { nom: "UN" }))).toEqual([[1, "UN", [2]], [2, "Deux", []], [3, "Trois", []]]);
    expect(court(await modifier(jeton, 3, { place: "haut" }))).toEqual([[3, "Trois", []], [1, "UN", [2]], [2, "Deux", []]]);
    expect(court(await modifier(jeton, 3, { nom: "Quatre", place: "bas" }))).toEqual([[1, "UN", [2]], [2, "Deux", []], [3, "Quatre", []]]);
  });

  it("PUT /groupes/membres : un agent ou une sélection, à la fin, en haut, contre un repère ; un repère absent vaut la fin", async () => {
    const { jeton } = await equipe("groupes-ranger@exemple.fr", 6);
    await creer(jeton, "Un", 2, 3, 4);
    await creer(jeton, "Deux", 5);
    const rend = async (corps: Json) => court(await ranger(jeton, corps)).map((g) => g[2]);
    expect(await rend({ membres: membres(6), groupe: 1 })).toEqual([[2, 3, 4, 6], [5]]);
    expect(await rend({ membres: membres(7, 5), groupe: 1, place: "haut" })).toEqual([[7, 5, 2, 3, 4, 6], []]);
    expect(await rend({ membres: membres(6, 7), groupe: 1, place: { avant: { agent: 3 } } })).toEqual([[5, 2, 6, 7, 3, 4], []]);
    expect(await rend({ membres: membres(5), groupe: 1, place: { apres: { agent: 6 } } })).toEqual([[2, 6, 5, 7, 3, 4], []]);
    expect(await rend({ membres: membres(3), groupe: 2, place: { avant: { agent: 2 } } })).toEqual([[2, 6, 5, 7, 4], [3]]);
    expect(await rend({ membres: membres(2), groupe: 1, place: { avant: { agent: 1 } } })).toEqual([[6, 5, 7, 4, 2], [3]]);
    // Un repère qui est lui-même déplacé n'est plus dans la liste.
    expect(await rend({ membres: membres(5), groupe: 1, place: { apres: { agent: 5 } } })).toEqual([[6, 7, 4, 2, 5], [3]]);
    // Hors de tout groupe, puis encore.
    expect(await rend({ membres: membres(7, 3), groupe: null })).toEqual([[6, 4, 2, 5], []]);
    expect(await rend({ membres: membres(7), groupe: null })).toEqual([[6, 4, 2, 5], []]);
  });

  it("PUT /groupes/membres sans groupe : chacun dans le sien, dans l'ordre qu'il y avait", async () => {
    const { jeton, titulaire } = await equipe("groupes-sien@exemple.fr", 7);
    await creer(jeton, "Un", 2, 3, 4);
    await creer(jeton, "Deux", 5, 6, 7);
    const rend = async (corps: Json) => court(await ranger(jeton, corps)).map((g) => g[2]);
    // L'agent 8 n'est dans aucun groupe : il n'y entre pas.
    expect(await rend({ membres: membres(7, 4, 3, 8), place: "haut" })).toEqual([[3, 4, 2], [7, 5, 6]]);
    expect(await rend({ membres: membres(7, 3), place: "bas" })).toEqual([[4, 2, 3], [5, 6, 7]]);
    expect(await rend({ membres: membres(3), place: { avant: { agent: 2 } } })).toEqual([[4, 3, 2], [5, 6, 7]]);
    expect(await lignes(titulaire, "SELECT 1 FROM places WHERE genre = 'agent' AND ref = 8")).toEqual([]);
  });

  it("PUT /groupes/membres sans groupe, contre un repère : seul le groupe du repère bouge", async () => {
    const { jeton } = await equipe("groupes-repere@exemple.fr", 7);
    await creer(jeton, "Un", 2, 3, 4);
    await creer(jeton, "Deux", 5, 6, 7);
    const rend = async (corps: Json) => court(await ranger(jeton, corps)).map((g) => g[2]);
    expect(await rend({ membres: membres(3, 5), place: { avant: { agent: 2 } } })).toEqual([[3, 2, 4], [5, 6, 7]]);
    expect(await rend({ membres: membres(3, 5), place: { apres: { agent: 6 } } })).toEqual([[3, 2, 4], [6, 5, 7]]);
    // Un seul agent, son repère dans l'autre groupe ; puis un repère, l'agent 8, hors de tout groupe.
    expect(await rend({ membres: membres(3), place: { apres: { agent: 7 } } })).toEqual([[3, 2, 4], [6, 5, 7]]);
    expect(await rend({ membres: membres(3, 6), place: { avant: { agent: 8 } } })).toEqual([[3, 2, 4], [6, 5, 7]]);
    // Un repère lui-même déplacé vaut toujours la fin, dans son groupe seulement.
    expect(await rend({ membres: membres(3, 6), place: { avant: { agent: 3 } } })).toEqual([[2, 4, 3], [6, 5, 7]]);
  });

  it("« /groupes/membres » n'est jamais pris pour un groupe, ni l'inverse", async () => {
    const { jeton } = await equipe("groupes-chemins@exemple.fr", 2);
    await creer(jeton, "Un", 2);
    const avant = await lus(jeton);
    expect(await ranger(jeton, { nom: "Autre" })).toEqual({ statut: 400, corps: { erreur: "membres invalide", champ: "membres" } });
    expect(await modifier(jeton, 1, { membres: membres(3) })).toEqual({ statut: 400, corps: { erreur: "membres inconnu", champ: "membres" } });
    for (const [chemin, methode, corps] of [
      ["/groupes/1/membres", "PUT", { membres: membres(3), groupe: 1 }], ["/groupes/membres/retablir", "POST", { nom: "Un", rang: 0, membres: [] }],
      ["/groupes/membres", "DELETE", undefined], ["/groupes/x1", "PUT", { nom: "Autre" }], ["/groupes/1/2", "PUT", { nom: "Autre" }],
    ] as const)
      expect((await appel(chemin, jeton, corps, methode)).statut, `${methode} ${chemin}`).toBe(404);
    expect(await lus(jeton)).toEqual(avant);
    expect(court(await modifier(jeton, 1, { nom: "Autre" }))).toEqual([[1, "Autre", [2]]]);
    expect(court(await ranger(jeton, { membres: membres(3), groupe: 1 }))).toEqual([[1, "Autre", [2, 3]]]);
  });

  const LONG = "é".repeat(NOM_GROUPE_MAX + 1);
  // Les mêmes contrôles du nom et des membres à la création et pour annuler.
  for (const [titre, chemin, reste] of [["POST /groupes", "/groupes", {}], ["POST /groupes/:id/retablir", "/groupes/2/retablir", { rang: 0 }]] as const)
    it(`${titre} : chaque refus nomme son champ et ne change rien`, async () => {
      const { jeton, titulaire } = await equipe(`groupes-refus-${chemin.length}@exemple.fr`, 2);
      await creer(jeton, "Un", 2);
      await creer(jeton, "Parti");
      await dissocier(jeton, 2);
      const avant = await places(titulaire);
      const SECRET = "ghp_" + "a1B2c3D4e5F6g7H8i9J0".repeat(2).slice(0, 36);
      const TROP = Array.from({ length: AGENTS_MAX + 1 }, (_, i) => ({ agent: i + 2 }));
      const poster = (corps: Json) => appel(chemin, jeton, { membres: [], ...reste, nom: "Neuf", ...corps });
      for (const nom of [undefined, null, 12, "", " \u200b\n ", LONG, SECRET, ["Un"]]) expect(await poster({ nom }), JSON.stringify(nom)).toMatchObject({ statut: 400, corps: { champ: "nom" } });
      for (const l of [null, "2", { agent: 2 }, [2], [{ agent: "2" }], [{ agent: 0 }], [{ agent: 1.5 }], [{}], [{ agent: 2, conversation: 3 }], [{ conversation: 3 }], [{ agent: 2 }, { agent: 2 }], TROP])
        expect(await poster({ membres: l }), JSON.stringify(l).slice(0, 60)).toMatchObject({ statut: 400, corps: { champ: "membres" } });
      expect(await poster({ membres: membres(1) })).toMatchObject({ statut: 409, corps: { champ: "membres" } });
      expect(await poster({ couleur: "bleu" })).toMatchObject({ statut: 400, corps: { champ: "couleur" } });
      if (chemin === "/groupes") expect(await creer(jeton, "Neuf", 2, 99)).toMatchObject({ statut: 404, corps: { champ: "membres" } });
      else {
        for (const rang of [undefined, null, "0", -1, 0.5, 201, 1e9]) expect(await poster({ rang }), String(rang)).toMatchObject({ statut: 400, corps: { champ: "rang" } });
        expect(await poster({ membres: undefined })).toMatchObject({ statut: 400, corps: { champ: "membres" } });
      }
      expect(await places(titulaire)).toEqual(avant);
      expect(await lus(jeton)).toEqual([[1, "Un", [2]]]);
    });

  it("les autres routes : chaque refus nomme son champ et ne change rien ; sans session, 401", async () => {
    const { jeton, titulaire } = await equipe("groupes-refus@exemple.fr", 2);
    await creer(jeton, "Un", 2);
    const avant = await places(titulaire);
    expect(await modifier(jeton, 9, { nom: "Neuf" })).toMatchObject({ statut: 404, corps: { champ: "id" } });
    expect(await dissocier(jeton, 9)).toMatchObject({ statut: 404, corps: { champ: "id" } });
    for (const [corps, champ] of [[{}, "nom"], [{ nom: null }, "nom"], [{ nom: LONG }, "nom"], [{ place: "milieu" }, "place"], [{ place: { avant: { agent: 2 } } }, "place"], [{ nom: "Neuf", place: null }, "place"], [{ nom: "Neuf", rang: 1 }, "rang"]] as const)
      expect(await modifier(jeton, 1, corps), JSON.stringify(corps).slice(0, 60)).toMatchObject({ statut: 400, corps: { champ } });

    for (const [corps, statut, champ] of [
      [{ groupe: 1 }, 400, "membres"], [{ membres: [], groupe: 1 }, 400, "membres"], [{ membres: [{ conversation: 2 }], groupe: 1 }, 400, "membres"], [{ membres: membres(1), groupe: 1 }, 409, "membres"],
      [{ membres: membres(99), groupe: 1 }, 404, "membres"], [{ membres: membres(3), groupe: "1" }, 400, "groupe"], [{ membres: membres(3), groupe: 0 }, 400, "groupe"], [{ membres: membres(3), groupe: 9 }, 404, "groupe"],
      [{ membres: membres(3) }, 400, "place"], [{ membres: membres(3), groupe: 1, place: "milieu" }, 400, "place"], [{ membres: membres(3), groupe: 1, place: { avant: 2 } }, 400, "place"],
      [{ membres: membres(3), groupe: 1, place: { avant: { agent: 2 }, apres: { agent: 2 } } }, 400, "place"], [{ membres: membres(3), groupe: 1, place: { contre: { agent: 2 } } }, 400, "place"], [{ membres: membres(3), groupe: 1, rang: 0 }, 400, "rang"],
    ] as const)
      expect(await ranger(jeton, corps), JSON.stringify(corps)).toMatchObject({ statut, corps: { champ } });

    expect(await places(titulaire)).toEqual(avant);
    expect(await lus(jeton)).toEqual([[1, "Un", [2]]]);
    for (const [methode, chemin] of [["GET", "/groupes"], ["POST", "/groupes"], ["PUT", "/groupes/1"], ["DELETE", "/groupes/1"], ["PUT", "/groupes/membres"], ["POST", "/groupes/1/retablir"]])
      expect((await appel(chemin, undefined, methode === "GET" ? undefined : {}, methode)).statut, `${methode} ${chemin}`).toBe(401);
  });

  it("un nom pris (casse, blancs, accents composés, « Archivés ») : 409 et le groupe qui le porte", async () => {
    const { jeton } = await equipe("groupes-doublons@exemple.fr", 0);
    await creer(jeton, "Équipe de l'été");
    await creer(jeton, "Autre");
    const pris = (groupe: number | "archives") => ({ statut: 409, corps: { erreur: "nom déjà pris", champ: "nom", groupe } });
    for (const nom of ["Équipe de l'été", "ÉQUIPE DE L'ÉTÉ", "  équipe \u00a0de  l’été ", "E\u0301quipe de l'e\u0301te\u0301"]) {
      expect(await creer(jeton, nom), nom).toEqual(pris(1));
      expect(await modifier(jeton, 2, { nom, place: "haut" }), nom).toEqual(pris(1));
    }
    for (const nom of ["Archivés", " ARCHIVÉS ", "Archive\u0301s"]) {
      expect(await creer(jeton, nom), nom).toEqual(pris("archives"));
      expect(await modifier(jeton, 2, { nom }), nom).toEqual(pris("archives"));
    }
    expect(await lus(jeton)).toEqual([[1, "Équipe de l'été", []], [2, "Autre", []]]);
    // Libre de nouveau dès que son groupe en change.
    await modifier(jeton, 1, { nom: "Hiver" });
    expect((await creer(jeton, "équipe de l'été")).statut).toBe(201);
  });

  // Les mêmes noms dans les essais de la console (console/tests/clone-groupes.test.ts).
  it("un nom garde ses émojis composés entiers ; ce qui se lit comme un blanc devient une espace, ce qui n'a pas de largeur s'en va", async () => {
    const { jeton } = await equipe("groupes-invisibles@exemple.fr", 0);
    await creer(jeton, "Neuf");
    for (const nom of ["👩\u200d💻 Dev", ...["gbeng", "gbsct", "gbwls"].map(drapeau), "👨\u200d👩\u200d👧 Famille", "👨🏽\u200d👩🏽\u200d👧🏽", "❤\ufe0f", "👩🏽\u200d⚕\ufe0f", "❤\ufe0e\u200d🔥\ufe0e", "\u{1f937}\u200d\u2642", "❤\u200d🔥 Feu", "#\ufe0f\u20e3*\ufe0f\u20e31\ufe0f\u20e3"])
      expect(court(await modifier(jeton, 1, { nom })), nom).toEqual([[1, nom, []]]);
    for (const [nom, garde] of [
      ...[..."\u0007\u115f\u1160\u200c\u2800\u3164\uffa0\ufff9\ud83d"].map((x) => [`Ven${x}tes`, "Ven tes"]),
      ["\u3164Paie\u2800\ufe0f", "Paie"], ["Paie \u034f\u{e0100} RH", "Paie RH"], ["葛\u{e0100}城市", "葛城市"], ["👩\u200dDev", "👩Dev"], ["a\u200b\u0301", "\u00e1"], ["1\ufe0f", "1"], [drapeau("ustx"), "🏴"],
      ["L’équipe d‘Anne ʼ", "L'équipe d'Anne '"], ["Ventes", "Ventes"],
    ])
      expect(court(await modifier(jeton, 1, { nom })), JSON.stringify(nom)).toEqual([[1, garde, []]]);
    for (const nom of ["\u3164", "\u2800 \ufe0f", "\ud83d", "\u{e0067}"]) expect(await creer(jeton, nom), JSON.stringify(nom)).toEqual({ statut: 400, corps: { erreur: "nom invalide", champ: "nom" } });
    expect(await creer(jeton, "Ventes\u3164")).toEqual({ statut: 409, corps: { erreur: "nom déjà pris", champ: "nom", groupe: 1 } });
  });

  it("une clé coupée par un caractère qui ne se voit pas reste un secret", async () => {
    const { jeton } = await equipe("groupes-cle@exemple.fr", 0);
    for (const x of ["", "\ufe0f", "\u034f", "\u{e0100}", "\u200b", "\u00ad", "\u200c", "\u2800", "\u3164", "\u115f", "\uffa0", "\u0600", "\u0000"])
      expect(await creer(jeton, "ghp_" + "a1B2c3D4e5".repeat(2) + x + "F6g7H8i9J0a1B2c3"), JSON.stringify(x)).toEqual({ statut: 400, corps: { erreur: REFUS_SECRET, champ: "nom" } });
    // Un numéro de carte sur deux lignes : seul le nom nettoyé le montre.
    expect(await creer(jeton, "4242 4242\n4242 4242")).toEqual({ statut: 400, corps: { erreur: REFUS_SECRET, champ: "nom" } });
  });

  it("un texte trop long est refusé avant d'être nettoyé ; un nom dont les lettres sont décomposées ne l'est pas", async () => {
    const { jeton } = await equipe("groupes-borne@exemple.fr", 0);
    expect(court(await creer(jeton, "e\u0323\u0302".repeat(NOM_GROUPE_MAX)))).toEqual([[1, "\u1ec7".repeat(NOM_GROUPE_MAX), []]]);
    expect(court(await modifier(jeton, 1, { nom: "Ventes".padEnd(6 * NOM_GROUPE_MAX) }))).toEqual([[1, "Ventes", []]]);
    expect(await creer(jeton, "Paie".padEnd(6 * NOM_GROUPE_MAX + 1))).toEqual({ statut: 400, corps: { erreur: "nom trop long", champ: "nom" } });
  });

  it("la longueur d'un nom se compte par point de code", async () => {
    const { jeton } = await equipe("groupes-points@exemple.fr", 0);
    expect((await creer(jeton, "🎉".repeat(NOM_GROUPE_MAX))).statut).toBe(201);
    expect(await creer(jeton, "🎉".repeat(NOM_GROUPE_MAX + 1))).toEqual({ statut: 400, corps: { erreur: "nom trop long", champ: "nom" } });
  });

  it(`${GROUPES_MAX} groupes au plus, et ${NOM_GROUPE_MAX} caractères par nom`, async () => {
    expect([GROUPES_MAX, NOM_GROUPE_MAX]).toEqual([100, 80]);
    const { jeton, titulaire } = await equipe("groupes-limite@exemple.fr", 0);
    await dans(titulaire, async (o) => {
      for (let i = 1; i < GROUPES_MAX; i++) expect(await o.creerGroupe({ nom: `Groupe ${i}` })).toHaveProperty("groupes");
    });
    const { dissocie } = (await dissocier(jeton, 99)).corps;
    expect(dissocie).toEqual({ id: 99, nom: "Groupe 99", rang: 98, membres: [] });
    expect((await creer(jeton, "é".repeat(NOM_GROUPE_MAX))).statut).toBe(201);
    expect((await creer(jeton, "Centième")).statut).toBe(201);
    const plein = { statut: 409, corps: { erreur: "trop de groupes", champ: "groupes" } };
    expect(await creer(jeton, "De trop")).toEqual(plein);
    expect(await retablir(jeton, 99, { nom: "Groupe 99", rang: 98, membres: [] })).toEqual(plein);
    expect(await lus(jeton)).toHaveLength(GROUPES_MAX);
  });

  it("99 agents dans un groupe : créés, rangés, dissociés et rétablis d'un coup", async () => {
    const { jeton } = await equipe("groupes-99@exemple.fr", AGENTS_MAX - 1);
    const tous = Array.from({ length: AGENTS_MAX - 1 }, (_, i) => i + 2);
    const envers = tous.toReversed();
    expect(court(await creer(jeton, "Tous", ...tous))).toEqual([[1, "Tous", tous]]);
    expect(court(await creer(jeton, "Encore tous", ...envers))).toEqual([[1, "Tous", []], [2, "Encore tous", envers]]);
    expect(court(await ranger(jeton, { membres: membres(...tous), groupe: 1 }))).toEqual([[1, "Tous", tous], [2, "Encore tous", []]]);
    expect(court(await ranger(jeton, { membres: membres(100, 2), place: "haut" }))[0][2]).toEqual(tous.filter((a) => a !== 100 && a !== 2).toSpliced(0, 0, 2, 100));
    const { dissocie } = (await dissocier(jeton, 1)).corps;
    expect(dissocie.membres).toHaveLength(AGENTS_MAX - 1);
    const { id, ...corps } = dissocie;
    expect(court(await retablir(jeton, id, corps))).toEqual([[1, "Tous", dissocie.membres.map((x: Json) => x.agent)], [2, "Encore tous", []]]);
    expect(court(await ranger(jeton, { membres: membres(...tous), groupe: null }))).toEqual([[1, "Tous", []], [2, "Encore tous", []]]);
  });
});

describe("un membre archivé, supprimé, ou dont la place est restée", () => {
  it("archivé, il garde sa place ; supprimé, il la quitte ; le groupe reste, même vide", async () => {
    const { jeton, titulaire } = await equipe("groupes-membres@exemple.fr", 3);
    await creer(jeton, "Un", 2, 3, 4);
    expect((await appel("/agents/3/etat", jeton, { archive: true }, "PUT")).statut).toBe(200);
    expect(await lus(jeton)).toEqual([[1, "Un", [2, 3, 4]]]);
    expect((await appel("/agents/3/etat", jeton, { archive: false }, "PUT")).statut).toBe(200);
    expect(await lus(jeton)).toEqual([[1, "Un", [2, 3, 4]]]);
    for (const [id, reste] of [[3, [2, 4]], [2, [4]], [4, []]] as const) {
      expect((await appel(`/agents/${id}`, jeton, undefined, "DELETE")).statut).toBe(200);
      expect(await lus(jeton)).toEqual([[1, "Un", reste]]);
    }
    expect(await places(titulaire)).toEqual([{ genre: "groupe", ref: 1, groupe: null, rang: 0 }]);
  });

  it("une place vers un agent absent (laissée par un code d'avant) n'apparaît nulle part et ne gêne aucune écriture", async () => {
    const { jeton, titulaire } = await equipe("groupes-orpheline@exemple.fr", 3);
    await creer(jeton, "Un", 2, 3);
    // Au milieu du groupe, et une autre au premier niveau.
    const orphelines = () => lignes(titulaire, "INSERT INTO places (genre, ref, groupe, rang) VALUES ('agent', 77, 1, 0), ('agent', 78, NULL, 0) ON CONFLICT DO NOTHING");
    await orphelines();
    expect(await lus(jeton)).toEqual([[1, "Un", [2, 3]]]);
    expect((await appel("/export", jeton)).corps.groupes).toEqual([{ id: 1, nom: "Un", membres: membres(2, 3) }]);
    expect(court(await ranger(jeton, { membres: membres(4), groupe: 1, place: { apres: { agent: 2 } } }))).toEqual([[1, "Un", [2, 4, 3]]]);
    expect(court(await ranger(jeton, { membres: membres(3), place: "haut" }))).toEqual([[1, "Un", [3, 2, 4]]]);
    expect(court(await creer(jeton, "Deux", 2))).toEqual([[1, "Un", [3, 4]], [2, "Deux", [2]]]);
    expect(court(await modifier(jeton, 2, { place: "haut" }))).toEqual([[2, "Deux", [2]], [1, "Un", [3, 4]]]);
    const { corps } = await dissocier(jeton, 1);
    expect(corps.dissocie).toEqual({ id: 1, nom: "Un", rang: 1, membres: membres(3, 4) });
    await orphelines();
    expect(court(await retablir(jeton, 1, { nom: "Un", rang: 1, membres: membres(77, 3, 4) }))).toEqual([[2, "Deux", [2]], [1, "Un", [3, 4]]]);
  });
});

describe("dissocier, puis annuler", () => {
  it("rend de quoi rétablir ; le groupe revient sous le même identifiant, à son rang, avec ses membres ; deux fois ne change rien", async () => {
    const { jeton, titulaire } = await equipe("groupes-annuler@exemple.fr", 3);
    await creer(jeton, "Un");
    await creer(jeton, "Deux", 4, 2, 3);
    await creer(jeton, "Trois");
    const r = await dissocier(jeton, 2);
    expect(r).toEqual({ statut: 200, corps: { groupes: [{ id: 1, nom: "Un", membres: [] }, { id: 3, nom: "Trois", membres: [] }], dissocie: { id: 2, nom: "Deux", rang: 1, membres: membres(4, 2, 3) } } });
    // Rien du groupe ne reste, et aucun agent n'est parti.
    expect(await places(titulaire)).toEqual([{ genre: "groupe", ref: 1, groupe: null, rang: 0 }, { genre: "groupe", ref: 3, groupe: null, rang: 2 }]);
    expect(await lignes(titulaire, "SELECT id FROM groupes")).toEqual([{ id: 1 }, { id: 3 }]);
    expect((await appel("/agents", jeton)).corps).toHaveLength(4);
    const { id, ...corps } = r.corps.dissocie;
    const attendu = [[1, "Un", []], [2, "Deux", [4, 2, 3]], [3, "Trois", []]];
    expect(court(await retablir(jeton, id, corps))).toEqual(attendu);
    await modifier(jeton, 2, { nom: "Renommé" });
    await creer(jeton, "Deux");
    expect(court(await retablir(jeton, id, { ...corps, rang: 0, membres: [] }))).toEqual([[1, "Un", []], [2, "Renommé", [4, 2, 3]], [3, "Trois", []], [4, "Deux", []]]);
  });

  it("un membre supprimé depuis est ignoré, un membre rangé ailleurs y reste ; un rang trop grand vaut la fin", async () => {
    const { jeton } = await equipe("groupes-entretemps@exemple.fr", 4);
    await creer(jeton, "Un", 2, 3, 4, 5);
    await creer(jeton, "Deux");
    const { id, ...corps } = (await dissocier(jeton, 1)).corps.dissocie;
    await appel("/agents/3", jeton, undefined, "DELETE");
    await ranger(jeton, { membres: membres(4), groupe: 2 });
    expect(court(await retablir(jeton, id, { ...corps, rang: 150 }))).toEqual([[2, "Deux", [4]], [1, "Un", [2, 5]]]);
  });

  it("un identifiant jamais donné répond 404, et ne pousse pas les suivants ; un nom repris depuis répond 409", async () => {
    const { jeton, titulaire } = await equipe("groupes-jamais@exemple.fr", 1);
    const corps = { nom: "Un", rang: 0, membres: membres(2) };
    expect((await retablir(jeton, 1, corps)).statut).toBe(404);
    await creer(jeton, "Un", 2);
    for (const id of [0, 2, 999_999_999, "9".repeat(30)]) expect(await retablir(jeton, id as number, { ...corps, nom: "Autre" }), String(id)).toEqual({ statut: 404, corps: { erreur: "groupe introuvable", champ: "id" } });
    await dissocier(jeton, 1);
    expect(court(await creer(jeton, "UN"))).toEqual([[2, "UN", []]]);
    const avant = await places(titulaire);
    expect(await retablir(jeton, 1, corps)).toEqual({ statut: 409, corps: { erreur: "nom déjà pris", champ: "nom", groupe: 2 } });
    expect(await retablir(jeton, 1, { ...corps, nom: "archivés" })).toMatchObject({ statut: 409, corps: { groupe: "archives" } });
    expect(await places(titulaire)).toEqual(avant);
    expect(court(await retablir(jeton, 1, { ...corps, nom: "Une" }))).toEqual([[1, "Une", [2]], [2, "UN", []]]);
  });
});

describe("la file des groupes", () => {
  /** La retenue du faux fournisseur (test/faux-modeles.js) : les requêtes de modèle qui portent ce mot attendent. */
  const retenue = async (corps?: Json) => (await (await env.FAUX.fetch("https://x/__retenue", corps && { method: "POST", body: JSON.stringify(corps) })).json()) as { retenues: number };

  it("un renommage passe pendant qu'un agent travaille", async () => {
    const { jeton } = await equipe("groupes-tache@exemple.fr", 1);
    await creer(jeton, "Un", 2);
    await retenue({ mots: ["zanzibar"], remettre: true });
    const demande = SELF.fetch("https://clone.megga.ai/agents/2/messages", { method: "POST", headers: { "content-type": "application/json", authorization: `Bearer ${jeton}` }, body: JSON.stringify({ texte: "Parle-moi de zanzibar." }) });
    try {
      while ((await retenue()).retenues < 1) await new Promise((f) => setTimeout(f, 10));
      const tarde = new Promise<Json>((f) => setTimeout(() => f({ corps: { groupes: "la file de l'agent" } }), 3_000));
      expect((await Promise.race([modifier(jeton, 1, { nom: "Deux" }), tarde])).corps.groupes).toEqual([{ id: 1, nom: "Deux", membres: membres(2) }]);
    } finally {
      await retenue({ mot: null });
    }
    expect((await demande).status).toBe(200);
  });

  it("deux créations du même nom : la seconde attend que la première, dont le nom se chiffre, soit écrite", async () => {
    const { jeton, titulaire } = await equipe("groupes-simultanes@exemple.fr", 0);
    let seconde: Promise<Json> | undefined;
    await pendant(titulaire, "c", (o) => {
      seconde = o.creerGroupe({ nom: "un" });
      return Promise.race([seconde, new Promise((f) => setTimeout(f, 100))]);
    });
    expect((await creer(jeton, "Un")).statut).toBe(201);
    expect(await seconde).toEqual({ statut: 409, erreur: "nom déjà pris", champ: "nom", groupe: 1 });
    expect(await lus(jeton)).toEqual([[1, "Un", []]]);
  });

  for (const methode of ["c", "d"] as const)
    it(`un agent supprimé pendant qu'un nom se ${methode === "c" ? "chiffre" : "déchiffre"} : ni créé avec lui, ni rétabli avec lui`, async () => {
      const { jeton, titulaire } = await equipe(`groupes-course-${methode}@exemple.fr`, 3);
      await creer(jeton, "Un", 2, 3, 4);
      await creer(jeton, "Deux");
      const { id, ...corps } = (await dissocier(jeton, 1)).corps.dissocie;
      await pendant(titulaire, methode, (o) => o.supprimerAgent(2));
      expect(await creer(jeton, "Trois", 3, 2)).toEqual({ statut: 404, corps: { erreur: "agent introuvable", champ: "membres" } });
      expect(await places(titulaire)).toEqual([{ genre: "groupe", ref: 2, groupe: null, rang: 1 }]);
      await pendant(titulaire, methode, (o) => o.supprimerAgent(3));
      expect(court(await retablir(jeton, id, corps))).toEqual([[1, "Un", [4]], [2, "Deux", []]]);
      expect((await places(titulaire)).filter((p) => p.genre === "agent")).toEqual([{ genre: "agent", ref: 4, groupe: 1, rang: 0 }]);
    });

  for (const [nom, methode, ecrire] of [
    ["chiffre pour un renommage", "c", (jeton: string) => modifier(jeton, 1, { nom: "Deux", place: "haut" })],
    ["déchiffre pour une dissociation", "d", (jeton: string) => dissocier(jeton, 1)],
  ] as const)
    it(`un groupe disparu pendant que son nom se ${nom} : 404, et aucune place écrite pour lui`, async () => {
      const { jeton, titulaire } = await equipe(`groupes-disparu-${methode}@exemple.fr`, 0);
      await creer(jeton, "Un");
      await pendant(titulaire, methode, async ({ m }) => {
        m.sql("DELETE FROM groupes");
        m.sql("DELETE FROM places");
      });
      expect(await ecrire(jeton)).toEqual({ statut: 404, corps: { erreur: "groupe introuvable", champ: "id" } });
      expect(await places(titulaire)).toEqual([]);
    });

  it("une écriture en échec n'arrête pas les suivantes", async () => {
    const { jeton, titulaire } = await equipe("groupes-echec@exemple.fr", 0);
    await pendant(titulaire, "c", async () => {
      throw new Error("panne d'essai");
    });
    expect((await creer(jeton, "Un")).statut).toBe(500);
    expect(court(await creer(jeton, "Un"))).toEqual([[1, "Un", []]]);
  });

  it("une écriture qui échoue en cours de route ne laisse rien", async () => {
    const { jeton, titulaire } = await equipe("groupes-moitie@exemple.fr", 2);
    await creer(jeton, "Un", 2, 3);
    const avant = await places(titulaire);
    // Le groupe neuf et son premier membre sont écrits quand la place du second échoue.
    await dans(titulaire, async ({ m }) => {
      const vrai = m.sql.bind(m);
      m.sql = ((q, ...p) => {
        if (q.startsWith("INSERT INTO places") && p[0] === "agent" && p[1] === 3) throw new Error("panne d'essai");
        return vrai(q, ...p);
      }) as VraiMagasin["sql"];
    });
    expect((await creer(jeton, "Deux", 2, 3)).statut).toBe(500);
    expect(await lignes(titulaire, "SELECT id FROM groupes")).toEqual([{ id: 1 }]);
    expect(await places(titulaire)).toEqual(avant);
  });
});

describe("le chiffrement, l'export, l'effacement du compte", () => {
  const tables = (titulaire: string) => lignes(titulaire, "SELECT name FROM sqlite_master WHERE name NOT LIKE '_cf_%'");

  it("le nom est chiffré en base ; l'export le rend en clair, avec les membres dans l'ordre", async () => {
    const { jeton, titulaire } = await equipe("groupes-export@exemple.fr", 2);
    await creer(jeton, "Zanzibar", 3, 2);
    const [{ nom_c }] = await lignes(titulaire, "SELECT nom_c FROM groupes");
    expect(nom_c).not.toContain("Zanzibar");
    expect((await toutDechiffre(titulaire)).groupes).toContain("Zanzibar");
    expect((await appel("/export", jeton)).corps.groupes).toEqual([{ id: 1, nom: "Zanzibar", membres: membres(3, 2) }]);
  });

  it("DELETE /compte n'en laisse rien", async () => {
    const { jeton, titulaire } = await equipe("groupes-efface@exemple.fr", 1);
    await creer(jeton, "Un", 2);
    expect((await appel("/compte", jeton, undefined, "DELETE")).statut).toBe(200);
    expect(await tables(titulaire)).toEqual([]);
    expect(await creer(jeton, "Deux")).toEqual({ statut: 401, corps: { erreur: "compte introuvable" } });
  });

  for (const [nom, methode, ecrire] of [
    ["une création", "c", (jeton: string) => creer(jeton, "Trois", 2)],
    ["un renommage", "c", (jeton: string) => modifier(jeton, 1, { nom: "Trois", place: "bas" })],
    ["une dissociation", "d", (jeton: string) => dissocier(jeton, 1)],
    ["une annulation", "c", (jeton: string) => retablir(jeton, 3, { nom: "Trois", rang: 0, membres: membres(2) })],
    ["un rangement, déjà écrit, dont la liste se déchiffre", "d", (jeton: string) => ranger(jeton, { membres: membres(2), groupe: 2 })],
  ] as const)
    it(`le compte effacé pendant ${nom} : 401, rien n'est réécrit, aucune table recréée, ni pour celle qui attend derrière`, async () => {
      const { jeton, titulaire } = await equipe(`groupes-efface-${nom.replace(/\W/g, "")}@exemple.fr`, 1);
      await creer(jeton, "Un", 2);
      await creer(jeton, "Deux");
      await creer(jeton, "Parti");
      await dissocier(jeton, 3);
      await pendant(titulaire, methode, (o) => o.effacer());
      const r = await Promise.all([ecrire(jeton), modifier(jeton, 2, { place: "haut" })]);
      for (const x of r) expect(x).toEqual({ statut: 401, corps: { erreur: "compte introuvable", champ: "compte" } });
      expect(await tables(titulaire)).toEqual([]);
    });
});
