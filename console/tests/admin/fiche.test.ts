import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { POST as creerClient } from "@/app/api/admin/clients/route";
import { PATCH as reglerFiche } from "@/app/api/admin/clients/[id]/fiche/route";
import { PUT as rattacher } from "@/app/api/admin/clients/[id]/parrain/route";
import { GET as lireLogo } from "@/app/api/admin/clients/[id]/logo/image/route";
import { DELETE as retirerLogo, PUT as poserLogo } from "@/app/api/admin/clients/[id]/logo/route";
import { oublier } from "@/lib/admin/atelier";
import { LOGO_MAX_OCTETS } from "@/lib/admin/fiche";
import { lireJournal } from "@/lib/admin/journal";
import { TA } from "@/lib/admin/textes";
import { TP } from "@/lib/admin/textes-parrainage";
import type { Base } from "@/lib/donnees/base";
import { acces, baseEssai, membre } from "./aides";

// La page Identité d'une entreprise : la fiche (PATCH, relayée telle quelle à l'atelier, qui la juge champ par champ), le
// logo (vérifié ici avant de partir, servi sans être deviné ni exécuté) et la fiche donnée à la création. L'atelier est simulé.

const etat = vi.hoisted(() => ({ db: undefined as unknown as Base }));
vi.mock("@/lib/base", async (original) => ({ ...(await original<typeof import("@/lib/base")>()), pret: async () => etat.db, donnees: () => etat.db }));
vi.mock("@/lib/auth", async (original) => ({
  ...(await original<typeof import("@/lib/auth")>()),
  sessionDe: async (r: Request) => {
    const qui = r.headers.get("x-essai-qui");
    return qui ? { user: { id: qui, email: `${qui}@megga.test`, name: qui } } : null;
  },
}));

type Simule = {
  statut: number;
  reponse: unknown;
  /** La réponse d'un GET, quand elle diffère (le client lu avant un changement de devise). */
  lu: unknown;
  /** Ce que Stripe encaisse pour elle (GET /atelier/abonnements). */
  encaissement: "carte" | "facture" | null;
  corpsBrut: Uint8Array | null;
  type: string;
  appels: { methode: string; chemin: string; corps: unknown }[];
};
const simule: Simule = { statut: 200, reponse: {}, lu: null, encaissement: null, corpsBrut: null, type: "", appels: [] };

beforeEach(async () => {
  oublier();
  Object.assign(simule, { statut: 200, reponse: {}, lu: null, encaissement: null, corpsBrut: null, type: "" });
  simule.appels.length = 0;
  vi.stubEnv("ATELIER_URL", "http://atelier.test");
  vi.stubEnv("ATELIER_JETON", "jeton-megga");
  vi.stubGlobal("fetch", vi.fn(async (url: string, init: RequestInit = {}) => {
    const u = new URL(url);
    simule.appels.push({ methode: init.method ?? "GET", chemin: u.pathname, corps: init.body ? JSON.parse(String(init.body)) : undefined });
    if (u.pathname === "/atelier/abonnements") return Response.json({ clients: [{ client: "garage-essai", stripe: { relie: !!simule.encaissement, encaissement: simule.encaissement } }] });
    if (simule.lu !== null && (init.method ?? "GET") === "GET") return Response.json(simule.lu);
    if (simule.statut !== 200) return Response.json(simule.reponse, { status: simule.statut });
    if (simule.corpsBrut) return new Response(Buffer.from(simule.corpsBrut), { headers: { "content-type": simule.type } });
    return Response.json(simule.reponse);
  }));
  etat.db = await baseEssai();
  await membre(etat.db, { utilisateur: "exploitant", role: "exploitation" });
  await membre(etat.db, { utilisateur: "lecteur", role: "lecture" });
  await membre(etat.db, { utilisateur: "admin", role: "administration" });
});
afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

const requete = (methode: string, qui: string, corps?: unknown, url = "http://localhost/api/admin/x") =>
  new Request(url, { method: methode, headers: { origin: "http://localhost", "x-essai-qui": qui }, body: corps === undefined ? undefined : JSON.stringify(corps) });
const pour = (id: string) => ({ params: Promise.resolve({ id }) });
const sans = { params: Promise.resolve({}) };
const journal = async () => (await lireJournal(etat.db, acces({ superadmin: true }), { page: 1 })).lignes.map((l) => [l.qui, l.action, l.resultat, l.detail]).reverse();

const PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13, 0x49, 0x48, 0x44, 0x52, 0, 0, 0, 0]);
const b64 = (o: Uint8Array) => Buffer.from(o).toString("base64");

describe("la fiche de l'entreprise", () => {
  it("relayée telle quelle à l'atelier ; le journal garde les noms des champs, jamais leurs valeurs", async () => {
    const corps = { responsable_email: "anne@exemple.ch", ville: "Sion" };
    simule.reponse = { client: "garage-essai", fiche: { ville: "Sion" } };
    const r = await reglerFiche(requete("PATCH", "exploitant", corps), pour("garage-essai"));
    expect([r.status, await r.json()]).toEqual([200, simule.reponse]);
    expect(simule.appels.filter((a) => a.methode !== "GET")).toEqual([{ methode: "PATCH", chemin: "/atelier/clients/garage-essai/fiche", corps }]);
    const ligne = (await journal()).filter((l) => l[1] === "clients.fiche").at(-1);
    expect(ligne?.[3]).toEqual({ champs: ["responsable_email", "ville"] });
    expect(JSON.stringify(ligne)).not.toContain("anne@exemple.ch");
  });

  it("les refus de l'atelier reviennent champ par champ ; un corps qui n'est pas un objet ne part pas", async () => {
    simule.statut = 422;
    simule.reponse = { erreur: "fiche invalide", details: [{ champ: "site", message: "Format non valable." }] };
    const r = await reglerFiche(requete("PATCH", "exploitant", { site: "javascript:x" }), pour("garage-essai"));
    expect([r.status, await r.json()]).toEqual([422, { erreur: "fiche invalide", champs: [{ champ: "site", message: "Format non valable." }] }]);
    simule.appels.length = 0;
    const liste = await reglerFiche(requete("PATCH", "exploitant", ["ville"]), pour("garage-essai"));
    expect([liste.status, await liste.json()]).toEqual([400, { erreur: TA.corpsObjet }]);
    expect(simule.appels).toEqual([]);
  });
});

describe("l'adresse où partent les factures : un geste sur l'argent", () => {
  const changer = async (qui: string, corps: unknown) => (await reglerFiche(requete("PATCH", qui, corps), pour("garage-essai"))).status;
  beforeEach(() => {
    simule.lu = { component_id: "garage-essai", devise: "CHF", fiche: { responsable_email: "compta@garage.test", ville: "Sion", tva: null } };
    simule.reponse = { client: "garage-essai", fiche: {} };
  });

  it("facturée par Stripe : la changer demande tarifs.regler, rien ne part sans lui", async () => {
    simule.encaissement = "facture";
    for (const corps of [{ responsable_email: "ailleurs@autre.test" }, { ville: null }, { tva: "CHE-1" }]) expect(await changer("exploitant", corps), JSON.stringify(corps)).toBe(403);
    expect(simule.appels.some((a) => a.methode === "PATCH")).toBe(false);
    // Les mêmes valeurs renvoyées par le formulaire, ou un autre champ : comme avant.
    expect(await changer("exploitant", { responsable_email: "compta@garage.test", ville: "Sion", tva: "", site: "https://garage.test" })).toBe(200);
    expect(await changer("admin", { responsable_email: "ailleurs@autre.test" })).toBe(200);
  });

  it("payée par carte, ou pas encore : clients.creer suffit", async () => {
    for (const encaissement of ["carte", null] as const) {
      simule.encaissement = encaissement;
      expect(await changer("exploitant", { responsable_email: "autre@garage.test" })).toBe(200);
    }
  });
});

describe("la devise dans la fiche : un geste sur l'argent", () => {
  it("changer la devise effective demande tarifs.regler : 403 sans lui, rien ne part", async () => {
    simule.lu = { component_id: "garage-essai", devise: "CHF", fiche: { devise: null } };
    const r = await reglerFiche(requete("PATCH", "exploitant", { devise: "EUR", ville: "Sion" }), pour("garage-essai"));
    expect(r.status).toBe(403);
    expect(simule.appels.map((a) => a.methode)).toEqual(["GET"]);
    const ligne = (await journal()).filter((l) => l[1] === "clients.fiche").at(-1);
    expect([ligne?.[2], ligne?.[3]]).toEqual(["refuse 403", { champs: ["devise", "ville"], devise: "EUR" }]);
  });

  it("la devise effective écrite telle quelle reste sous clients.creer ; avec tarifs.regler, elle change", async () => {
    simule.lu = { component_id: "garage-essai", devise: "CHF", fiche: { devise: null } };
    simule.reponse = { client: "garage-essai", fiche: { devise: "CHF" } };
    const meme = await reglerFiche(requete("PATCH", "exploitant", { devise: "CHF", ville: "Sion" }), pour("garage-essai"));
    expect(meme.status).toBe(200);
    expect(simule.appels.at(-1)).toEqual({ methode: "PATCH", chemin: "/atelier/clients/garage-essai/fiche", corps: { devise: "CHF", ville: "Sion" } });
    const autre = await reglerFiche(requete("PATCH", "admin", { devise: "USD" }), pour("garage-essai"));
    expect(autre.status).toBe(200);
    const ligne = (await journal()).filter((l) => l[1] === "clients.fiche").at(-1);
    expect(ligne?.[3]).toEqual({ champs: ["devise"], devise: "USD" });
  });

  it("le refus de l'atelier (409, l'entreprise paie) revient tel quel", async () => {
    simule.lu = { component_id: "garage-essai", devise: "CHF", fiche: { devise: "CHF" } };
    simule.statut = 409;
    const erreur = "devise : elle reste CHF tant que l'entreprise a un abonnement ou une facture payée";
    simule.reponse = { erreur };
    const r = await reglerFiche(requete("PATCH", "admin", { devise: "EUR" }), pour("garage-essai"));
    expect([r.status, (await r.json()).erreur]).toEqual([409, erreur]);
  });
});

describe("le parrain saisi dans Identité", () => {
  it("le code normalisé part à l'atelier ; le journal garde le geste, jamais le code", async () => {
    simule.reponse = { client: "garage-essai" };
    const r = await rattacher(requete("PUT", "admin", { code: " abcd-2345 " }), pour("garage-essai"));
    expect(r.status).toBe(200);
    expect(simule.appels).toEqual([{ methode: "PUT", chemin: "/atelier/clients/garage-essai/parrain", corps: { code: "ABCD2345" } }]);
    const ligne = (await journal()).filter((l) => l[1] === "parrainage.rattacher").at(-1);
    expect(ligne?.[3] ?? null).toBeNull();
    expect(JSON.stringify(ligne)).not.toContain("ABCD2345");
  });

  it("un code mal formé ne part pas ; sans tarifs.regler, refusé", async () => {
    const r = await rattacher(requete("PUT", "admin", { code: "abc" }), pour("garage-essai"));
    expect([r.status, await r.json()]).toEqual([400, { erreur: TP.codeInvalide }]);
    const l = await rattacher(requete("PUT", "lecteur", { code: "ABCD2345" }), pour("garage-essai"));
    expect(l.status).toBe(403);
    const e = await rattacher(requete("PUT", "exploitant", { code: "ABCD2345" }), pour("garage-essai"));
    expect(e.status).toBe(403);
    expect(simule.appels).toEqual([]);
  });
});

describe("le logo de l'entreprise", () => {
  it("un PNG part à l'atelier ; le journal garde type et taille, jamais les données", async () => {
    simule.reponse = { client: "garage-essai", logo: { type: "image/png", octets: PNG.length, version: "abcdef012345" } };
    const r = await poserLogo(requete("PUT", "exploitant", { type: "image/png", donnees: b64(PNG) }), pour("garage-essai"));
    expect([r.status, await r.json()]).toEqual([200, simule.reponse]);
    expect(simule.appels).toEqual([{ methode: "PUT", chemin: "/atelier/clients/garage-essai/logo", corps: { type: "image/png", donnees: b64(PNG) } }]);
    expect((await journal()).filter((l) => l[1] === "clients.logo").at(-1)?.[3]).toEqual({ type: "image/png", octets: PNG.length });
  });

  it("un SVG, des octets d'un autre type, du base64 mal formé ou trop lourd : refusés avant de partir", async () => {
    const svg = new TextEncoder().encode('<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>');
    const cas: [unknown, number, string][] = [
      [{ type: "image/svg+xml", donnees: b64(svg) }, 400, TA.logoInvalide],
      [{ type: "image/png", donnees: b64(svg) }, 400, TA.logoInvalide],
      [{ type: "image/png", donnees: "pas du base64" }, 400, TA.logoInvalide],
      [{ type: "image/png" }, 400, TA.logoInvalide],
      [{ type: "image/png", donnees: b64(new Uint8Array(LOGO_MAX_OCTETS + 3)) }, 413, TA.logoTropLourd],
    ];
    for (const [corps, statut, erreur] of cas) {
      const r = await poserLogo(requete("PUT", "exploitant", corps), pour("garage-essai"));
      expect([r.status, await r.json()]).toEqual([statut, { erreur }]);
    }
    expect(simule.appels).toEqual([]);
  });

  it("supprimé par l'atelier, au journal", async () => {
    simule.reponse = { client: "garage-essai", logo: null, retire: true };
    const r = await retirerLogo(requete("DELETE", "exploitant"), pour("garage-essai"));
    expect([r.status, await r.json()]).toEqual([200, simule.reponse]);
    expect(simule.appels).toEqual([{ methode: "DELETE", chemin: "/atelier/clients/garage-essai/logo", corps: undefined }]);
    expect((await journal()).filter((l) => l[1] === "clients.logoSupprime").map((l) => l[2])).toEqual(["ok"]);
  });

  it("servi à qui voit le client, avec son type, nosniff et une politique qui n'autorise rien ; en cache seulement avec ?v=", async () => {
    simule.corpsBrut = PNG;
    simule.type = "image/png";
    const r = await lireLogo(requete("GET", "lecteur"), pour("garage-essai"));
    expect(r.status).toBe(200);
    expect(new Uint8Array(await r.arrayBuffer())).toEqual(PNG);
    expect(r.headers.get("content-type")).toBe("image/png");
    expect(r.headers.get("x-content-type-options")).toBe("nosniff");
    expect(r.headers.get("content-security-policy")).toContain("default-src 'none'");
    expect(r.headers.get("cache-control")).toBe("private, no-cache");
    const v = await lireLogo(requete("GET", "lecteur", undefined, "http://localhost/api/admin/x?v=abcdef012345"), pour("garage-essai"));
    expect(v.headers.get("cache-control")).toContain("immutable");
    expect((await journal()).length).toBe(0); // une lecture ne laisse rien au journal
  });

  it("un type que l'atelier ne devrait jamais rendre (du HTML) n'est pas servi ; aucun logo : 404", async () => {
    simule.corpsBrut = new TextEncoder().encode("<script>alert(1)</script>");
    simule.type = "text/html";
    expect((await lireLogo(requete("GET", "lecteur"), pour("garage-essai"))).status).toBe(502);
    Object.assign(simule, { corpsBrut: null, statut: 404, reponse: { erreur: "aucun logo" } });
    expect((await lireLogo(requete("GET", "lecteur"), pour("garage-essai"))).status).toBe(404);
  });
});

describe("la création avec la fiche et le pays", () => {
  const corps = { gabarit: "generaliste", client: { id: "nouveau-essai", entreprise: "Nouveau", zone: "europe" }, nom_agent: "Alix" };

  it("tout part en un appel ; le journal garde le pays et les noms des champs", async () => {
    const fiche = { tva: "CHE-123.456.789 TVA", responsable_email: "chef@nouveau.ch" };
    simule.reponse = { client: "nouveau-essai", version: 1, pays: "CH", fiche };
    const r = await creerClient(requete("POST", "exploitant", { ...corps, pays: "CH", fiche }), sans);
    expect(r.status).toBe(201);
    expect(simule.appels).toEqual([{ methode: "POST", chemin: "/atelier/clients", corps: { ...corps, pays: "CH", fiche } }]);
    const ligne = (await journal()).filter((l) => l[1] === "clients.creer").at(-1);
    expect(ligne?.[3]).toMatchObject({ id: "nouveau-essai", pays: "CH", fiche: ["tva", "responsable_email"] });
    expect(JSON.stringify(ligne)).not.toContain("chef@nouveau.ch");
  });

  it("un pays hors de la liste ou une fiche qui n'est pas un objet : rien ne part", async () => {
    const pays = await creerClient(requete("POST", "exploitant", { ...corps, pays: "ZZ" }), sans);
    expect([pays.status, await pays.json()]).toEqual([400, { erreur: TA.paysInvalide }]);
    const fiche = await creerClient(requete("POST", "exploitant", { ...corps, fiche: "Sion" }), sans);
    expect([fiche.status, await fiche.json()]).toEqual([400, { erreur: TA.corpsObjet }]);
    expect(simule.appels).toEqual([]);
  });
});
