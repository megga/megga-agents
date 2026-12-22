import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { POST as ecrireAgent } from "@/app/api/clone/agents/[id]/messages/route";
import { PARTIES_MAX } from "@/app/api/clone/messages/envoi";
import { POST as ecrire } from "@/app/api/clone/messages/route";
import { cleSaisie, cleTransmis, oublierBrouillons, oublierBrouillonsPartis } from "@/components/clone/etats";
import { oublierSessions } from "@/lib/clone";
import { borner, texteTransmis } from "@/lib/clone-menu";
import { BORNES_PIECES } from "@/lib/clone-pieces";
import { aDeclarer, BORNES_TRANSMIS, composer, corpsDuMessage, lireGardes, lireTransmis, rendu, reprendre, restants } from "@/lib/clone-transmis";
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
    const declares = aDeclarer(restants(pose.transmis, envoye), envoye);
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
    expect(motsDuTitulaire(pose.texte, aDeclarer(restants(pose.transmis, pose.texte), pose.texte))).toBe("Qu'en penses-tu ?");
  });

  it("deux textes transmis l'un après l'autre : les deux déclarés", () => {
    const max = texteTransmis(TC.menuMessage.transmis("Max"), "Le devis part demain.", MAX);
    const un = composer({ texte: LEA, transmis: [LEA] }, { texte: "", transmis: [] }, MAX);
    const deux = composer({ texte: max, transmis: [max] }, un, MAX);
    expect(deux).toEqual({ texte: `${max}\n\n${LEA}`, transmis: [max, LEA] });
    const envoye = `${deux.texte}\n\nRésume les deux.`;
    expect(motsDuTitulaire(envoye, aDeclarer(restants(deux.transmis, envoye), envoye))).toBe("Résume les deux.");
    // Le même texte transmis deux fois : déclaré une fois.
    expect(composer({ texte: LEA, transmis: [LEA] }, un, MAX)).toEqual(un);
  });

  it("la borne de la saisie coupe un texte transmis plus tôt : ce qu'il en reste est déclaré, tel que la saisie le contient", () => {
    const long = texteTransmis(TC.menuMessage.transmis("Max"), "m".repeat(MAX), MAX);
    expect(long.length).toBe(MAX);
    const avant = composer({ texte: long, transmis: [long] }, { texte: "", transmis: [] }, MAX);
    const apres = composer({ texte: LEA, transmis: [LEA] }, avant, MAX);
    expect(apres.texte.length).toBe(MAX);
    expect(apres.texte.startsWith(`${LEA}\n\n`)).toBe(true);
    const reste = long.slice(0, MAX - LEA.length - 2);
    expect(apres.transmis).toEqual([LEA, reste]);
    // La porte retrouve tout : aucun mot n'est du titulaire, et la règle prudente (« rien ne compte ») n'a pas à jouer.
    const declares = aDeclarer(restants(apres.transmis, apres.texte), apres.texte);
    expect(lireALaPorte(declares)).toEqual([LEA, reste]);
    for (const x of declares) expect(apres.texte.includes(x)).toBe(true);
    // Coupé tout entier (il commençait après la borne) : il sort de la liste.
    const plein = composer({ texte: long, transmis: [long] }, { texte: LEA, transmis: [LEA] }, MAX);
    expect(plein).toEqual({ texte: long, transmis: [long] });
    // Les mots du titulaire coupés par la borne ne deviennent jamais du texte transmis.
    const mots = composer({ texte: long.slice(0, MAX - 10), transmis: [long.slice(0, MAX - 10)] }, { texte: "mes mots à moi", transmis: [] }, MAX);
    expect(mots.transmis).toEqual([long.slice(0, MAX - 10)]);
  });

  it("un texte transmis déjà retouché reste déclaré tel que posé, coupe ou non", () => {
    const retouche = { texte: LEA.replace("prêt", "presque prêt"), transmis: [LEA] };
    const long = texteTransmis(TC.menuMessage.transmis("Max"), "m".repeat(MAX), MAX).slice(0, MAX - 40);
    expect(composer({ texte: long, transmis: [long] }, retouche, MAX).transmis).toEqual([long, LEA]);
  });
});

describe("ce qui reste déclaré à l'envoi", () => {
  it("un texte transmis entièrement retiré de la saisie sort de la liste : le message garde ses mots", () => {
    const t = "Rappelle-moi d'appeler le notaire demain matin.";
    expect(restants([LEA], t)).toEqual([]);
    expect(aDeclarer(restants([LEA], t), t)).toEqual([]);
  });

  it("un texte encore là en partie reste déclaré tel que posé : le cas prudent du contrat", () => {
    const retouche = `${LEA.replace("Le bilan est prêt.\n", "")}\n\nEnvoie-lui un rappel.`;
    expect(restants([LEA], retouche)).toEqual([LEA]);
    expect(motsDuTitulaire(retouche, aDeclarer(restants([LEA], retouche), retouche))).toBe("");
    // Il n'en reste qu'une adresse, au milieu des mots du titulaire : elle vient encore de l'agent.
    const adresse = "Écris à paul@exemple.ch pour la signature.";
    expect(restants([LEA], adresse)).toEqual([LEA]);
    // Ou un lien.
    const lien = texteTransmis(TC.menuMessage.transmis("Lea"), "Le dossier : https://exemple.ch/d/42", MAX);
    expect(restants([lien], "Ouvre https://exemple.ch/d/42 et résume.")).toEqual([lien]);
  });

  it("entier dans la saisie, où qu'il soit et quelles que soient les fins de ligne : déclaré", () => {
    expect(restants([LEA], `Lis ceci.\n\n${LEA}`)).toEqual([LEA]);
    expect(restants([LEA], LEA.replace(/\n/g, "\r\n"))).toEqual([LEA]);
    // Posé deux fois, il compte deux fois (la déclaration en a besoin) ; il ne se déclare qu'une.
    expect(restants([LEA, LEA, " "], LEA)).toEqual([LEA, LEA]);
    expect(aDeclarer([LEA, LEA], LEA)).toEqual([LEA]);
  });

  it("il n'en reste qu'une adresse courte ou un hôte, collés à d'autres signes dans la réponse : encore déclaré", () => {
    const colles = texteTransmis(TC.menuMessage.transmis("Lea"), "Écrire à mailto:bob@site.example, <a@b.example>,<c@d.example> ou [ici](https://lieu.example/x).Merci", MAX);
    for (const t of ["Va pour bob@site.example", "Réponds à c@d.example", "Ouvre lieu.example", "Va pour BOB@Site.example"]) expect(aDeclarer([colles], t), t).toEqual([colles]);
    // Collé à la phrase qui suit, l'hôte se reconnaît aussi.
    const suivi = texteTransmis(TC.menuMessage.transmis("Lea"), "Voir ab@cd.example.Merci", MAX);
    expect(aDeclarer([suivi], "Va pour ab@cd.example")).toEqual([suivi]);
    // Une autre adresse, ou des mots courants : ce message est bien le sien.
    for (const t of ["Écris à lui@autre.example", "Voir ici, merci"]) expect(aDeclarer([colles], t), t).toEqual([]);
  });

  it("posé deux fois, une copie coupée ou retouchée : rien du message ne compte comme ses mots", () => {
    const vide = { texte: "", transmis: [] };
    const un = composer({ texte: LEA, transmis: [LEA] }, vide, MAX);
    const avecMots = { ...un, texte: `${un.texte}\n\nMes mots.` };
    const deux = composer({ texte: LEA, transmis: [LEA] }, avecMots, MAX);
    // Les deux copies entières : ses mots restent les siens, même une adresse qu'il a tapée.
    const entier = `${deux.texte} Écris à paul@exemple.ch.`;
    expect(motsDuTitulaire(entier, aDeclarer(restants(deux.transmis, entier), entier))).toBe("Mes mots. Écris à paul@exemple.ch.");
    // La borne coupe la seconde copie.
    const long = "m".repeat(MAX - LEA.length - 34);
    const coupe = composer({ texte: long, transmis: [long] }, deux, MAX);
    expect(coupe.texte.length).toBe(MAX);
    expect(motsDuTitulaire(coupe.texte, aDeclarer(restants(coupe.transmis, coupe.texte), coupe.texte))).not.toContain("a répondu");
    // Il retouche la seconde.
    const retouche = deux.texte.replace(/est prêt(?![\s\S]*est prêt)/, "n'est pas prêt");
    expect(retouche).not.toBe(deux.texte);
    expect(motsDuTitulaire(retouche, aDeclarer(restants(deux.transmis, retouche), retouche))).toBe("");
    // Il en retire une tout entière : l'autre se déclare, et ses mots comptent.
    const retiree = `${LEA}\n\nMes mots.`;
    expect(aDeclarer(restants(deux.transmis, retiree), retiree)).toEqual([LEA]);
  });

  it("rien à déclarer sans texte ; plus de textes que la porte n'en admet : tout le message est déclaré, rien n'est tu", () => {
    expect(aDeclarer([LEA], "  ")).toEqual([]);
    const six = Array.from({ length: BORNES_TRANSMIS.nombre + 1 }, (_, i) => texteTransmis(TC.menuMessage.transmis(`Agent${i}`), `réponse numéro ${i} de l'agent`, MAX));
    const t = `${six.join("\n\n")}\n\nFais la synthèse.`;
    expect(restants(six, t)).toEqual(six);
    const declares = aDeclarer(six, t);
    expect(declares).toEqual([t]);
    expect(lireALaPorte(declares)).toEqual([t]);
    expect(motsDuTitulaire(t, declares)).toBe("");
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
    oublierBrouillonsPartis(abimee.s, "uA", []);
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
    // Le texte, les textes transmis et les pièces : autant de parties admises.
    expect(PARTIES_MAX).toBe(BORNES_PIECES.nombre + 2);
  });

  it("en formulaire, un saut de ligne pèse une unité comme dans la saisie : un texte à la borne part, un de plus est refusé", async () => {
    const plein = "ligne\n".repeat(MAX).slice(0, MAX - 1) + "x";
    expect(plein.length).toBe(MAX);
    expect((await ecrire(multipart("/api/clone/messages", formulaire(plein)))).status).toBe(200);
    expect((await ecrire(multipart("/api/clone/messages", formulaire(`${plein}x`)))).status).toBe(400);
    expect(versLaPorte().map((a) => a.champs?.[0])).toEqual([["texte", plein]]);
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
