import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { POST as ecrireAgent } from "@/app/api/clone/agents/[id]/messages/route";
import { PARTIES_MAX } from "@/app/api/clone/messages/envoi";
import { POST as ecrire } from "@/app/api/clone/messages/route";
import { cleSaisie, cleTransmis, oublierBrouillons, oublierBrouillonsPartis } from "@/components/clone/etats";
import { oublierSessions } from "@/lib/clone";
import { borner, texteTransmis } from "@/lib/clone-menu";
import { BORNES_PIECES } from "@/lib/clone-pieces";
import { aDeclarer, BORNES_TRANSMIS, composer, corpsDuMessage, lireGardes, lireTransmis, lireTransmisDuFormulaire, rendu, reprendre, saisir, type Saisie } from "@/lib/clone-transmis";
import { TC } from "@/lib/textes-clone";
import { BORNES_TRANSMIS as BORNES_DU_MOTEUR, lireTransmis as lireALaPorte, motsDuTitulaire } from "../../clone/commun/transmis";

// Le texte transmis d'un agent, déclaré par la console (clone/commun/transmis.ts) : ce que la conversation retient de ce
// que « Transmettre » a posé dans la saisie, ce qu'elle en déclare à l'envoi, et ce que la route relaie à la porte. La porte
// est simulée ; ses propres fonctions (lireTransmis, motsDuTitulaire) jugent ce que la console déclare.

const etat = vi.hoisted(() => ({ titulaire: "t_essai" as string | null }));
vi.mock("@/lib/auth", () => ({
  sessionDe: async () => (etat.titulaire ? { user: { id: "u1" }, session: {} } : null),
  facteursDe: async () => ({}),
}));
vi.mock("@/lib/base", () => ({ pret: async () => ({}) }));
vi.mock("@/lib/clone", async (original) => ({
  ...(await original<typeof import("@/lib/clone")>()),
  cloneDe: async () => (etat.titulaire ? { titulaire: etat.titulaire, zone: "europe" } : undefined),
  facteurExige: async () => false,
}));
vi.mock("next/server", async (original) => ({ ...(await original<typeof import("next/server")>()), connection: async () => {} }));

/** Ce que la porte a reçu : le chemin, et le corps (le JSON tel qu'écrit, ou le formulaire champ par champ). */
type Recu = { chemin: string; brut?: string; champs?: [string, string][] };
const porte = { appels: [] as Recu[] };

beforeEach(() => {
  oublierSessions();
  etat.titulaire = "t_essai";
  porte.appels.length = 0;
  vi.stubEnv("CLONE_URL", "http://porte.test");
  vi.stubEnv("CLONE_JETON", "jeton-de-la-console-des-essais-32-caracteres-au-moins");
  vi.stubEnv("BETTER_AUTH_URL", "https://console.megga.ai");
  vi.stubEnv("APP_URL", "https://app.megga.ai");
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string, init: RequestInit = {}) => {
      const u = new URL(url);
      if (u.pathname === "/interne/session") return Response.json({ jeton: "session-porte" });
      const recu: Recu = { chemin: u.pathname };
      if (init.body instanceof FormData) recu.champs = [...init.body.entries()].map(([k, v]) => [k, typeof v === "string" ? v : `fichier:${v.name}`]);
      else if (init.body !== undefined) recu.brut = String(init.body);
      porte.appels.push(recu);
      return Response.json({ reponse: "Bien reçu." });
    }),
  );
});
afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

const entetes = { origin: "https://app.megga.ai", "x-megga-compte": "u1" };
const json = (chemin: string, corps: unknown) =>
  new Request(`https://app.megga.ai${chemin}`, { method: "POST", headers: { ...entetes, "content-type": "application/json" }, body: JSON.stringify(corps) });
const multipart = (chemin: string, f: FormData) => new Request(`https://app.megga.ai${chemin}`, { method: "POST", headers: entetes, body: f });
/** Un formulaire comme l'écran l'envoie : le texte, les textes transmis s'il y en a, une pièce. */
function formulaire(texte: string, transmis?: string | string[]): FormData {
  const f = new FormData();
  f.set("texte", texte);
  for (const t of typeof transmis === "string" ? [transmis] : (transmis ?? [])) f.append("transmis", t);
  f.append("pieces", new File(["a"], "a.txt", { type: "text/plain" }));
  return f;
}
const versLaPorte = () => porte.appels.filter((a) => a.chemin !== "/interne/session");

const LEA = texteTransmis(TC.menuMessage.transmis("Lea"), "Le bilan est prêt.\nIl manque la signature de paul@exemple.ch.", BORNES_PIECES.texte);
const MAX = BORNES_PIECES.texte;

describe("les bornes et la lecture du champ", () => {
  it("les bornes de la console sont celles de la porte", () => {
    expect(BORNES_TRANSMIS).toEqual(BORNES_DU_MOTEUR);
    expect(BORNES_TRANSMIS.texte).toBe(BORNES_PIECES.texte);
  });

  it("la console lit le champ comme la porte : absent, bien formé, mal formé, hors bornes", () => {
    const cas: unknown[] = [
      undefined,
      [],
      ["a"],
      ["  a  ", "a", "b"],
      ["a", "b", "c", "d", "e"],
      ["a", "b", "c", "d", "e", "f"],
      ["x".repeat(BORNES_TRANSMIS.texte)],
      ["x".repeat(BORNES_TRANSMIS.texte + 1)],
      [""],
      ["   "],
      [1],
      [null],
      "a",
      null,
      {},
      0,
    ];
    for (const c of cas) expect(lireTransmis(c), JSON.stringify(c)).toEqual(lireALaPorte(c));
    expect(lireTransmis(["  a  ", "a", "b"])).toEqual(["a", "b"]);
    expect(lireTransmis(["a", "b", "c", "d", "e", "f"])).toBeNull();
  });
});

describe("ce que la saisie retient d'un texte posé par « Transmettre »", () => {
  it("un texte posé puis envoyé sans retouche : déclaré tel quel, et la porte le retrouve", () => {
    const pose = composer({ texte: LEA, transmis: [LEA] }, { texte: "", transmis: [] }, MAX);
    expect(pose).toEqual({ texte: LEA, transmis: [LEA] });
    // Le titulaire ajoute ses mots après, puis envoie : le message part rogné, comme `envoyer` le fait.
    const envoye = `${pose.texte}\n\nEnvoie-le à Paul.  `.trim();
    const declares = aDeclarer(pose.transmis, envoye);
    expect(declares).toEqual([LEA]);
    expect(lireALaPorte(declares)).toEqual([LEA]);
    expect(motsDuTitulaire(envoye, lireALaPorte(declares) ?? [])).toBe("Envoie-le à Paul.");
    // Par un formulaire, les fins de ligne arrivent en CRLF : la porte le retrouve aussi.
    expect(motsDuTitulaire(envoye.replace(/\n/g, "\r\n"), declares)).toBe("Envoie-le à Paul.");
  });

  it("posé devant ce qui était déjà écrit, comme l'écran le rend", () => {
    const pose = composer({ texte: LEA, transmis: [LEA] }, { texte: "Qu'en penses-tu ?", transmis: [] }, MAX);
    expect(pose.texte).toBe(borner(rendu("Qu'en penses-tu ?", LEA), MAX));
    expect(pose.texte).toBe(`${LEA}\n\nQu'en penses-tu ?`);
    expect(motsDuTitulaire(pose.texte, aDeclarer(pose.transmis, pose.texte))).toBe("Qu'en penses-tu ?");
  });

  it("deux textes transmis l'un après l'autre : les deux déclarés", () => {
    const max = texteTransmis(TC.menuMessage.transmis("Max"), "Le devis part demain.", MAX);
    const un = composer({ texte: LEA, transmis: [LEA] }, { texte: "", transmis: [] }, MAX);
    const deux = composer({ texte: max, transmis: [max] }, un, MAX);
    expect(deux).toEqual({ texte: `${max}\n\n${LEA}`, transmis: [max, LEA] });
    const envoye = `${deux.texte}\n\nRésume les deux.`;
    expect(motsDuTitulaire(envoye, aDeclarer(deux.transmis, envoye))).toBe("Résume les deux.");
    // Le même texte transmis de nouveau dans une saisie qui n'a que lui : il n'y est qu'une fois, la liste aussi.
    expect(composer({ texte: LEA, transmis: [LEA] }, un, MAX)).toEqual(un);
  });

  it("la borne de la saisie coupe un texte transmis plus tôt : il reste déclaré tel que posé, et rien du message ne compte", () => {
    const long = texteTransmis(TC.menuMessage.transmis("Max"), "m".repeat(MAX), MAX);
    const avant = composer({ texte: long, transmis: [long] }, { texte: "", transmis: [] }, MAX);
    const apres = composer({ texte: LEA, transmis: [LEA] }, avant, MAX);
    expect(apres.texte.length).toBe(MAX);
    expect(apres.texte.startsWith(`${LEA}\n\n`)).toBe(true);
    expect(apres.transmis).toEqual([LEA, long]);
    const declares = aDeclarer(apres.transmis, apres.texte);
    expect(lireALaPorte(declares)).not.toBeNull();
    expect(motsDuTitulaire(apres.texte, declares)).toBe("");
    // Les mots du titulaire coupés par la borne ne deviennent jamais du texte transmis.
    const mots = composer({ texte: long.slice(0, MAX - 10), transmis: [long.slice(0, MAX - 10)] }, { texte: "mes mots à moi", transmis: [] }, MAX);
    expect(mots.transmis).toEqual([long.slice(0, MAX - 10)]);
  });
});

describe("la règle : déclaré tant que le champ n'a pas été vidé", () => {
  const vide: Saisie = { texte: "", transmis: [], vides: [] };
  /** La saisie après un « Transmettre », comme l'écran la compose. */
  const poser = (s: Saisie, x: string): Saisie => ({ ...composer({ texte: x, transmis: [x] }, s, MAX), vides: [] });
  /** Ce que la porte compte comme les mots du titulaire. */
  const mots = (s: Saisie) => {
    const t = s.texte.trim();
    const l = aDeclarer(s.transmis, t);
    return l.length ? motsDuTitulaire(t, lireALaPorte(l) ?? ["refusé"]) : t;
  };

  it("intact : les mots autour comptent, même une adresse que la réponse portait", () => {
    const s = saisir(poser(vide, LEA), `Lis ceci.\n\n${LEA}\n\nÉcris à paul@exemple.ch.`);
    expect(mots(s)).toBe("Lis ceci.\nÉcris à paul@exemple.ch.");
    // Les fins de ligne d'un formulaire ne le font pas manquer.
    expect(aDeclarer([LEA], LEA.replace(/\n/g, "\r\n"))).toEqual([LEA]);
  });

  it("retouché, effacé en partie ou en entier sans vider le champ : rien ne compte, si court que soit le reste", () => {
    const s = saisir(poser(vide, LEA), `${LEA}\n\nMes mots.`);
    for (const t of [
      `${LEA.replace("prêt", "en retard")}\n\nMes mots.`,
      "Écris à paul@exemple.ch",
      "Va sur http://1.1",
      "Va sur ev\uFE0F.cc",
      "Note +33612345678",
      "Mes mots.",
    ]) {
      expect(mots(saisir(s, t)), t).toBe("");
      expect(aDeclarer(s.transmis, t), t).toEqual([t]);
    }
  });

  it("le champ vidé : tout repart de rien, même pour le domaine ou l'en-tête de la réponse effacée", () => {
    const s = saisir(poser(vide, LEA), "");
    expect(s.transmis).toEqual([]);
    expect(mots(saisir(s, "Écris à marie@exemple.ch."))).toBe("Écris à marie@exemple.ch.");
    // Des blancs seuls valent un champ vide.
    expect(saisir(poser(vide, LEA), " \n ").transmis).toEqual([]);
    // Une autre réponse du même agent, après la mauvaise.
    const autre = texteTransmis(TC.menuMessage.transmis("Lea"), "Le devis part demain.", MAX);
    const deux = poser(s, autre);
    expect(mots(saisir(deux, `${deux.texte}\n\nEnvoie-le à jean@client.example.`))).toBe("Envoie-le à jean@client.example.");
  });

  it("un texte transmis qui revient entier dans le champ (annuler, coller) est déclaré de nouveau", () => {
    const videe = saisir(poser(vide, LEA), "");
    const revenue = saisir(videe, `${LEA}\n\nMes mots.`);
    expect(revenue.transmis).toEqual([LEA]);
    expect(mots(revenue)).toBe("Mes mots.");
    // Retouché ensuite, il se tient à la règle.
    expect(mots(saisir(revenue, "Il manque la signature de paul@exemple.ch."))).toBe("");
    // Déjà dans la liste, il n'y entre pas une seconde fois.
    expect(saisir(revenue, `${revenue.texte} Encore.`).transmis).toEqual([LEA]);
  });

  it("une annulation après un champ vidé : tout ce qui y était posé est déclaré, retouché ou en morceaux", () => {
    const retouche = LEA.replace("prêt", "fini");
    const videe = saisir(saisir(poser(vide, LEA), retouche), "");
    for (const t of [retouche, LEA.slice(0, 20), LEA.slice(-20)]) expect(mots(saisir(videe, t, "annuler")), t).toBe("");
    // Intact, ses mots comptent toujours.
    expect(mots(saisir(saisir(videe, LEA, "annuler"), `${LEA}\n\nMes mots.`))).toBe("Mes mots.");
    // Annuler ses propres mots n'y ramène rien.
    const siens = saisir(videe, "Mes mots à moi");
    expect(mots(saisir(siens, "Mes mots", "annuler"))).toBe("Mes mots");
    // Un champ jamais vidé d'un texte transmis : rien à déclarer.
    expect(saisir(saisir(vide, ""), "Mes mots", "annuler").transmis).toEqual([]);
  });

  it("tout le champ remplacé d'un coup vaut un champ vidé, sauf si un texte transmis y est encore", () => {
    const s = poser(vide, LEA);
    const remplace = saisir(s, "Écris à paul@exemple.ch.", "remplacer");
    expect(mots(remplace)).toBe("Écris à paul@exemple.ch.");
    expect(mots(saisir(remplace, LEA.replace("prêt", "fini"), "annuler"))).toBe("");
    expect(saisir(s, `${LEA} Vu.`, "remplacer").transmis).toEqual([LEA]);
  });

  it("deux réponses dont l'une commence comme l'autre : la courte ne passe pas pour revenue dans la longue", () => {
    const longue = `${LEA} Je l'envoie à Paul ?`;
    const s = poser(saisir(poser(vide, LEA), ""), longue);
    expect(mots(saisir(s, `${longue}\n\nOui.`))).toBe("Oui.");
    // Les deux posées, vidées, puis ramenées par une annulation.
    const deux = poser(poser(vide, LEA), longue);
    expect(mots(saisir(saisir(saisir(deux, ""), deux.texte, "annuler"), `${deux.texte}\n\nOui.`))).toBe("Oui.");
    // Collée de nouveau après un vidage, la courte est déclarée.
    expect(saisir(saisir(poser(vide, LEA), ""), LEA).transmis).toEqual([LEA]);
  });

  it("une seconde copie collée par le titulaire, puis retouchée : rien ne compte", () => {
    const deux = saisir(poser(vide, LEA), `${LEA}\n\n${LEA}`);
    expect(mots(saisir(deux, `${LEA}\n\n${LEA.replace("prêt", "fini")}`))).toBe("");
  });

  it("posé deux fois : les deux copies entières, ses mots comptent ; une seule retouchée ou coupée, rien", () => {
    const un = poser(vide, LEA);
    const deux = poser(saisir(un, `${un.texte}\n\nMes mots.`), LEA);
    expect(deux.transmis).toEqual([LEA, LEA]);
    expect(mots(deux)).toBe("Mes mots.");
    const retouche = deux.texte.replace(/est prêt(?![\s\S]*est prêt)/, "n'est pas prêt");
    expect(retouche).not.toBe(deux.texte);
    expect(mots(saisir(deux, retouche))).toBe("");
    // Le compte tient à la relecture de la conversation, et à un message refusé qui revient au champ.
    const relue = { ...deux, ...reprendre(deux, deux, true, MAX) };
    expect(mots(saisir(relue, retouche))).toBe("");
    const refusee = { ...vide, ...composer({ texte: deux.texte, transmis: deux.transmis }, vide) };
    expect(mots(saisir(refusee, retouche))).toBe("");
    // Un troisième texte arrive, la borne coupe la seconde copie.
    const long = "m".repeat(MAX - LEA.length - 34);
    expect(mots(poser(deux, long))).toBe("");
  });

  it("un texte transmis contenu dans un autre ne passe pas pour retrouvé quand sa propre copie est retouchée", () => {
    const debut = LEA.slice(0, LEA.indexOf(" Il manque") > 0 ? LEA.indexOf(" Il manque") : 30).trim();
    expect(LEA.includes(debut)).toBe(true);
    const s = poser(poser(vide, LEA), debut);
    expect(mots(saisir(s, `${debut.replace("bilan", "budget")}\n\n${LEA}\n\nMes mots.`))).toBe("");
    expect(mots(saisir(s, `${debut}\n\n${LEA}\n\nMes mots.`))).toBe("Mes mots.");
  });

  it("rien à déclarer sans texte ; plus de textes que la porte n'en admet : tout le message est déclaré, rien n'est tu", () => {
    expect(aDeclarer([LEA], "  ")).toEqual([]);
    const six = Array.from({ length: BORNES_TRANSMIS.nombre + 1 }, (_, i) => texteTransmis(TC.menuMessage.transmis(`Agent${i}`), `réponse numéro ${i} de l'agent`, MAX));
    const t = `${six.join("\n\n")}\n\nFais la synthèse.`;
    const declares = aDeclarer(six, t);
    expect(declares).toEqual([t]);
    expect(lireALaPorte(declares)).toEqual([t]);
    expect(motsDuTitulaire(t, declares)).toBe("");
    // Le même texte posé six fois ne pèse qu'une place dans la liste.
    expect(aDeclarer(Array(6).fill(LEA), Array(6).fill(LEA).join("\n\n"))).toEqual([LEA]);
    const cinq = six.slice(0, BORNES_TRANSMIS.nombre);
    expect(aDeclarer(cinq, t)).toEqual(cinq);
  });

  it("le corps du message : avec la liste quand elle n'est pas vide, sinon le même qu'avant, octet pour octet", () => {
    expect(JSON.stringify(corpsDuMessage("Bonjour", []))).toBe('{"texte":"Bonjour"}');
    expect(JSON.stringify(corpsDuMessage("a b", ["a"]))).toBe('{"texte":"a b","transmis":["a"]}');
  });
});

describe("la liste suit le brouillon", () => {
  /** Le stockage de l'onglet, simulé. */
  function onglet(depart: Record<string, string> = {}) {
    const garde = new Map<string, string>(Object.entries(depart));
    const s = {
      get length() {
        return garde.size;
      },
      key: (i: number) => [...garde.keys()][i] ?? null,
      getItem: (k: string) => garde.get(k) ?? null,
      removeItem: (k: string) => void garde.delete(k),
    };
    return { s, cles: () => [...garde.keys()].sort() };
  }

  it("sa clé : par compte et par conversation, à côté de celle du texte", () => {
    expect(cleTransmis("uA")).toBe("clone-transmis:0:uA");
    expect(cleTransmis("uA", 12)).toBe("clone-transmis:12:uA");
    expect(cleTransmis("uA")).not.toBe(cleSaisie("uA"));
    expect(cleTransmis("uA")).not.toBe(cleTransmis("uB"));
  });

  it("oubliée avec le brouillon : à la déconnexion, à l'arrivée d'un autre compte, avec un agent supprimé", () => {
    const depart = { [cleSaisie("uA")]: "a", [cleTransmis("uA")]: '["a"]', [cleSaisie("uB")]: "b", [cleTransmis("uB")]: '["b"]', [cleTransmis("uA", 7)]: '["c"]', "clone-transmis": "d", autre: "f" };
    const tous = onglet(depart);
    oublierBrouillons(tous.s);
    expect(tous.cles()).toEqual(["autre"]);
    const sauf = onglet(depart);
    oublierBrouillons(sauf.s, "uA");
    expect(sauf.cles()).toEqual(["autre", cleSaisie("uA"), cleTransmis("uA"), cleTransmis("uA", 7)].sort());
    const partis = onglet(depart);
    oublierBrouillonsPartis(partis.s, "uA", [1]);
    expect(partis.cles()).not.toContain(cleTransmis("uA", 7));
    expect(partis.cles()).toContain(cleTransmis("uA"));
    // Une liste sans le clone n'est pas une liste lue (la porte le rend toujours) : rien ne s'efface sur elle.
    const abimee = onglet(depart);
    for (const l of [[], [8]]) oublierBrouillonsPartis(abimee.s, "uA", l);
    expect(abimee.cles()).toContain(cleTransmis("uA", 7));
  });

  it("relue de l'onglet : une liste de textes, sinon rien", () => {
    expect(lireGardes(JSON.stringify([LEA, "b"]))).toEqual([LEA, "b"]);
    for (const brut of [null, "", "pas du JSON", "null", '"a"', '{"0":"a"}']) expect(lireGardes(brut), String(brut)).toEqual([]);
    expect(lireGardes('["a", 1, "", null, "b"]')).toEqual(["a", "b"]);
  });

  it("le brouillon gardé revient avec sa liste", () => {
    const garde = { texte: `${LEA}\n\nEt ensuite ?`, transmis: [LEA] };
    const vide = { texte: "", transmis: [] };
    // Le champ est vide : le brouillon revient tel quel.
    expect(reprendre(vide, garde, false, MAX)).toEqual(garde);
    // Le titulaire a déjà tapé : ce qu'il a tapé reste, comme avant.
    expect(reprendre({ texte: "déjà tapé", transmis: [] }, garde, false, MAX)).toEqual({ texte: "déjà tapé", transmis: [] });
    // Un texte transmis est arrivé avant le brouillon : le brouillon le suit, et les deux listes aussi.
    const max = texteTransmis(TC.menuMessage.transmis("Max"), "Le devis part demain.", MAX);
    const recu = reprendre({ texte: max, transmis: [max] }, garde, true, MAX);
    expect(recu).toEqual({ texte: `${max}\n\n${garde.texte}`, transmis: [max, LEA] });
    // Relu une seconde fois (la conversation rechargée) : rien ne double.
    expect(reprendre(recu, garde, true, MAX)).toEqual(recu);
  });

  it("le message refusé revient au champ avec ce qu'il déclarait, devant ce qui a été tapé depuis", () => {
    const parti = `${LEA}\n\nEnvoie-le à Paul.`;
    expect(composer({ texte: parti, transmis: [LEA] }, { texte: "tapé depuis", transmis: [] })).toEqual({ texte: `${parti}\n\ntapé depuis`, transmis: [LEA] });
    expect(composer({ texte: parti, transmis: [LEA] }, { texte: "", transmis: [] })).toEqual({ texte: parti, transmis: [LEA] });
  });
});

describe("la route relaie le champ à la porte", () => {
  it("en JSON : la liste relue part avec le texte, au clone comme à un agent", async () => {
    const r = await ecrire(json("/api/clone/messages", { texte: `  ${LEA}\n\nEnvoie-le.  `, transmis: [`  ${LEA}  `, LEA] }));
    expect(r.status).toBe(200);
    const a = await ecrireAgent(json("/api/clone/agents/7/messages", { texte: `${LEA}\n\nEnvoie-le.`, transmis: [LEA] }), { params: Promise.resolve({ id: "7" }) });
    expect(a.status).toBe(200);
    const corps = JSON.stringify({ texte: `${LEA}\n\nEnvoie-le.`, transmis: [LEA] });
    expect(versLaPorte()).toEqual([
      { chemin: "/messages", brut: corps },
      { chemin: "/agents/7/messages", brut: corps },
    ]);
  });

  it("sans texte transmis, absent ou liste vide : le corps d'avant, octet pour octet", async () => {
    await ecrire(json("/api/clone/messages", { texte: "Bonjour" }));
    await ecrire(json("/api/clone/messages", { texte: "Bonjour", transmis: [] }));
    await ecrire(multipart("/api/clone/messages", formulaire("Bonjour")));
    await ecrire(multipart("/api/clone/messages", formulaire("Bonjour", "[]")));
    const champs: [string, string][] = [["texte", "Bonjour"], ["pieces", "fichier:a.txt"]];
    expect(versLaPorte()).toEqual([
      { chemin: "/messages", brut: '{"texte":"Bonjour"}' },
      { chemin: "/messages", brut: '{"texte":"Bonjour"}' },
      { chemin: "/messages", champs },
      { chemin: "/messages", champs },
    ]);
  });

  it("en formulaire : un champ « transmis », la liste en JSON, relue puis remise telle que la porte la lit", async () => {
    const r = await ecrire(multipart("/api/clone/messages", formulaire(`${LEA}\n\nRegarde la pièce.`, JSON.stringify([` ${LEA} `, LEA]))));
    expect(r.status).toBe(200);
    const a = await ecrireAgent(multipart("/api/clone/agents/7/messages", formulaire("Vu.", JSON.stringify(["Vu."]))), { params: Promise.resolve({ id: "7" }) });
    expect(a.status).toBe(200);
    expect(versLaPorte()).toEqual([
      // Le texte d'un formulaire arrive avec ses fins de ligne en CRLF : la route les remet comme la saisie les a écrites.
      { chemin: "/messages", champs: [["texte", `${LEA}\n\nRegarde la pièce.`], ["transmis", JSON.stringify([LEA])], ["pieces", "fichier:a.txt"]] },
      { chemin: "/agents/7/messages", champs: [["texte", "Vu."], ["transmis", '["Vu."]'], ["pieces", "fichier:a.txt"]] },
    ]);
    // Ce que la porte reçoit là, elle le retrouve : les mots du titulaire sont le message sans le texte transmis.
    const [[, texte], [, liste]] = versLaPorte()[0].champs ?? [];
    expect(motsDuTitulaire(texte, lireALaPorte(JSON.parse(liste)) ?? [])).toBe("Regarde la pièce.");
    // Le texte, les textes transmis, les photos et les pièces : autant de parties admises.
    expect(PARTIES_MAX).toBe(BORNES_PIECES.nombre + 3);
  });

  it("en formulaire, un saut de ligne pèse une unité comme dans la saisie : un texte à la borne part, un de plus est refusé", async () => {
    const plein = "ligne\n".repeat(MAX).slice(0, MAX - 1) + "x";
    expect(plein.length).toBe(MAX);
    expect((await ecrire(multipart("/api/clone/messages", formulaire(plein)))).status).toBe(200);
    expect((await ecrire(multipart("/api/clone/messages", formulaire(`${plein}x`)))).status).toBe(400);
    expect(versLaPorte().map((a) => a.champs?.[0])).toEqual([["texte", plein]]);
  });

  it("en formulaire, la liste est bornée avant sa lecture : la plus longue permise se lit, une plus longue est refusée", () => {
    // Chaque signe écrit en six (\u0001 à \u0005) : la plus longue écriture d'une liste permise.
    const pleine = Array.from({ length: BORNES_TRANSMIS.nombre }, (_, i) => String.fromCharCode(i + 1).repeat(BORNES_TRANSMIS.texte));
    expect(JSON.stringify(pleine).length).toBe(5 * (6 * 4000 + 3) + 1);
    expect(lireTransmisDuFormulaire([JSON.stringify(pleine)])).toEqual(pleine);
    const lecture = vi.spyOn(JSON, "parse");
    expect(lireTransmisDuFormulaire([JSON.stringify(["x".repeat(200_000)])])).toBeNull();
    const lus = lecture.mock.calls.length;
    lecture.mockRestore();
    expect(lus).toBe(0);
  });

  it("une liste mal formée ou hors bornes : refusée comme un champ invalide, rien ne part", async () => {
    const mauvais: unknown[] = ["a", null, {}, [1], [""], ["x".repeat(BORNES_TRANSMIS.texte + 1)], ["a", "b", "c", "d", "e", "f"]];
    for (const transmis of mauvais) {
      const r = await ecrire(json("/api/clone/messages", { texte: "Bonjour", transmis }));
      expect([r.status, await r.json()], JSON.stringify(transmis)).toEqual([400, { erreur: TC.erreurChamps }]);
    }
    const champs: (string | string[])[] = ["pas du JSON", "null", '"a"', "{}", "[1]", '[""]', JSON.stringify(["a", "b", "c", "d", "e", "f"]), ['["a"]', '["b"]']];
    for (const transmis of champs) {
      const r = await ecrire(multipart("/api/clone/messages", formulaire("Bonjour", transmis)));
      expect([r.status, await r.json()], JSON.stringify(transmis)).toEqual([400, { erreur: TC.erreurChamps }]);
    }
    // Un fichier dans le champ : refusé aussi.
    const f = formulaire("Bonjour");
    f.append("transmis", new File(['["a"]'], "t.json", { type: "application/json" }));
    expect((await ecrire(multipart("/api/clone/messages", f))).status).toBe(400);
    expect(versLaPorte()).toEqual([]);
  });
});
