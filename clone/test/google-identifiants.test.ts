// L'identifiant que MEGGA donne à un appel d'outil quand Google n'en rend pas, ou rend deux fois le même (passerelle/src/google.ts) :
// le contrôle de sortie de la passerelle le lit avec le reste du tour, et n'y trouve jamais une donnée. Celui que Google
// choisit reste contrôlé, quelle que soit sa forme.
//
// Le tirage est fixé ici : la passerelle tourne dans le moteur de l'essai (pas dans son Worker construit d'avance), face au
// même faux fournisseur et à la même trésorerie. Tous les noms et les numéros sont inventés.

import { createExecutionContext, env } from "cloudflare:test";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Connu, Message, RequeteModele } from "../commun/modele";
import { contientA } from "../passerelle/src/classes";
import { identifiantAppel } from "../passerelle/src/google";
import { Passerelle } from "../passerelle/src/index";
import { fuite, nouvelleTable } from "../passerelle/src/pseudonymes";
import { OUTILS_CLONE } from "../src/titulaire/outils";
import { journal, viderJournaux } from "./c3-outils";

type Json = Record<string, any>;
type Tirage = ReturnType<typeof crypto.randomUUID>;

/** Un tirage qui a la clé d'un numéro, et un autre où le contrôle lit un prénom connu. */
const COMME_UN_NUMERO: Tirage = "07f99ed9-cf26-4b98-93c3-d00936c3e080";
const COMME_UN_PRENOM: Tirage = "1b9d6bcd-edda-4b2d-9b5d-ab8dfbbd4bed";
const EDDA: Connu = { genre: "personne", valeur: "Edda Muster" };
/** Une carte d'essai dans un identifiant : le contrôle la lit toujours, alors qu'un UUID entier n'est plus lu comme un numéro. */
const UNE_CARTE = "abc-4111-1111-1111-1111";

const REGLAGES = {
  GOOGLE_API_KEY: "cle-google-essai", MODELE_GOOGLE_LEGER: "gemini-3.5-flash-lite", MODELE_GOOGLE_STANDARD: "gemini-4-hydrogen", MODELE_GOOGLE_DIFFICILE: "gemini-4-carbon",
  FOURNISSEUR: "google", REFLEXION: "moyen,moyen,moyen",
  MAISON_URL: "https://maison.exemple/maison/v1", MAISON_MODELE_PETIT: "petit", MAISON_MODELE_GRAND: "grand",
  PRIX_GOOGLE_LEGER: "0.3,2.5,0.03", PRIX_GOOGLE_STANDARD: "1.5,7.5,0.075", PRIX_GOOGLE_DIFFICILE: "4,20,0.2", PRIX_MAISON_PETIT: "0.2,0.3,0", PRIX_MAISON_GRAND: "0.35,0.75,0",
  PLAFOND_JOUR_GOOGLE: "50", PLAFOND_JOUR_MAISON: "20",
  TRESORERIE: env.TRESORERIE_ESSAI,
};
const generer = (r: RequeteModele) => new Passerelle(createExecutionContext(), REGLAGES as unknown as ConstructorParameters<typeof Passerelle>[1]).generer(r);
const requete = (nouveaux: Message[], fil?: string, systeme = "You are the user's personal AI clone."): RequeteModele => ({
  titulaire: "t_essai_identifiants",
  tache: "tache-identifiants",
  gamme: "standard",
  niveau: "standard",
  systeme,
  outils: OUTILS_CLONE.map((o) => ({ nom: o.nom, description: o.description, schema: o.schema })),
  nouveaux,
  connus: [EDDA],
  langue: "fr",
  ...(fil ? { fil } : {}),
});
const texte = (t: string): Message => ({ role: "titulaire", blocs: [{ type: "texte", texte: t }] });
const resultats = (ids: string[]): Message => ({ role: "titulaire", blocs: ids.map((id) => ({ type: "resultat" as const, id, contenu: "[]" })) });
const identifiants = (r: { blocs: { type: string; id?: string }[] }) => r.blocs.flatMap((b) => (b.type === "outil" ? [b.id ?? ""] : []));
const chezGoogle = async () => (await journal()).filter((x) => /:generateContent$/.test(x.chemin)).map((x) => JSON.parse(x.corps) as Json);

/** Ce que Google rend, réécrit avant que la passerelle le lise : pour choisir l'identifiant d'un appel à sa place. */
let reecrire: (corps: string) => string = (c) => c;
beforeEach(async () => {
  await viderJournaux();
  reecrire = (c) => c;
  vi.stubGlobal("fetch", async (u: string, i?: RequestInit) => {
    const r = await env.FAUX.fetch(u, { method: i?.method, headers: i?.headers, body: i?.body });
    return u.includes(":generateContent") ? new Response(reecrire(await r.text()), { status: r.status, headers: r.headers }) : r;
  });
});
afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

const TIRAGES = [
  ["un numéro", COMME_UN_NUMERO],
  ["un prénom connu", COMME_UN_PRENOM],
] as const;

describe("l'identifiant donné par MEGGA", () => {
  it("un numéro ou un prénom connu, écrits tels quels, seraient pris pour une donnée", () => {
    expect(contientA(`appel_${UNE_CARTE}`)).toBe(true);
    expect(fuite(`appel_${COMME_UN_PRENOM}`, nouvelleTable(), [EDDA])).toBe("personne");
  });

  it("des consonnes d'un seul tenant, une par chiffre du tirage : deux tirages ne donnent jamais le même", () => {
    vi.spyOn(crypto, "randomUUID").mockReturnValue("01234567-89ab-cdef-fedc-ba9876543210");
    expect(identifiantAppel()).toBe("appel_bcdfghjklmnpqrsttsrqpnmlkjhgfdcb");
  });

  it("sur 5 000 tirages fixes, le contrôle n'y trouve rien", () => {
    // Un générateur à graine fixe : les mêmes tirages à chaque passage.
    let etat = 20261226;
    const mot = () => {
      etat = (etat + 0x6d2b79f5) | 0;
      let x = Math.imul(etat ^ (etat >>> 15), 1 | etat);
      x = (x + Math.imul(x ^ (x >>> 7), 61 | x)) ^ x;
      return ((x ^ (x >>> 14)) >>> 0).toString(16).padStart(8, "0");
    };
    const tirages = Array.from({ length: 5_000 }, () => [mot(), mot(), mot(), mot()].join("").replace(/^(.{8})(.{4})(.{4})(.{4})(.{12})$/, "$1-$2-$3-$4-$5") as Tirage);
    const tirage = vi.spyOn(crypto, "randomUUID");
    for (const t of tirages) {
      tirage.mockReturnValueOnce(t);
      const id = identifiantAppel();
      expect(contientA(id), id).toBe(false);
    }
  });

  it.each(TIRAGES)("sans identifiant de Google, un tirage lu comme %s : la tâche reste chez Google, qui ne le revoit pas", async (_, tirage) => {
    vi.spyOn(crypto, "randomUUID").mockReturnValue(tirage);
    const sys = "You are the user's personal AI clone. SANS-ID";
    const r1 = await generer(requete([texte('OUTIL chercher_mails {"requete":"devis"}')], undefined, sys));
    expect(r1).toMatchObject({ route: "exterieur", arret: "outils" });
    const r2 = await generer(requete([resultats(identifiants(r1))], r1.fil, sys));
    expect({ route: r2.route, motif: r2.motif, arret: r2.arret }).toEqual({ route: "exterieur", motif: undefined, arret: "fin" });
    const [, second] = await chezGoogle();
    expect(second.contents[2].parts).toEqual([{ functionResponse: { name: "chercher_mails", response: { output: "[]" } } }]);
  });

  it.each(TIRAGES)("un identifiant rendu deux fois, un tirage lu comme %s : la tâche reste chez Google", async (_, tirage) => {
    vi.spyOn(crypto, "randomUUID").mockReturnValue(tirage);
    const r1 = await generer(requete([texte("DOUBLON-GOOGLE Le devis et l'agenda.")]));
    const ids = identifiants(r1);
    expect(ids).toEqual(["fc-doublon", expect.stringMatching(/^appel_/)]);
    const r2 = await generer(requete([resultats(ids)], r1.fil));
    expect({ route: r2.route, motif: r2.motif, arret: r2.arret }).toEqual({ route: "exterieur", motif: undefined, arret: "fin" });
    const [, second] = await chezGoogle();
    expect(second.contents[2].parts).toEqual([
      { functionResponse: { id: "fc-doublon", name: "chercher_mails", response: { output: "[]" } } },
      { functionResponse: { name: "voir_agenda", response: { output: "[]" } } },
    ]);
  });
});

describe("l'identifiant choisi par Google", () => {
  it.each([
    ["un numéro", UNE_CARTE, "fuite-evitee:classe-A"],
    ["un prénom connu", COMME_UN_PRENOM, "fuite-evitee:personne"],
  ] as const)("reste contrôlé, même à la forme de ceux de MEGGA : lu comme %s, le tour reste sur les modèles maison", async (_, tirage, motif) => {
    const id = `appel_${tirage}`;
    reecrire = (c) => c.replace('"fc-par-1"', JSON.stringify(id));
    const r1 = await generer(requete([texte("PARALLELES-GOOGLE Le devis et l'agenda.")]));
    expect(identifiants(r1)).toEqual([id, "fc-par-2"]);
    expect((JSON.parse(r1.fil) as Json).appelsGoogle[id]).toEqual({ nom: "chercher_mails", natif: true });
    expect(await generer(requete([resultats([id, "fc-par-2"])], r1.fil))).toMatchObject({ route: "maison", motif });
    expect(await chezGoogle()).toHaveLength(1);
  });
});
