import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { GET as lireAccueil } from "@/app/api/clone/accueil/route";
import { POST as regler } from "@/app/api/clone/autonomie/route";
import { POST as lien } from "@/app/api/clone/comptes/lien/route";
import { GET as retourGoogle } from "@/app/api/clone/google/route";
import { POST as corriger } from "@/app/api/clone/portrait/route";
import { oublierSessions } from "@/lib/clone";
import { actives, carteDe, elements, versMessages } from "@/lib/clone-accueil";
import { TC } from "@/lib/textes-clone";

// L'accueil du clone dans la console (lot C2.3) : les cartes lues, le fil relu à la porte, et les routes qui parlent à la
// porte au nom du titulaire seul (le lien de Google, son retour, les corrections du portrait, le curseur). La porte est simulée.

const etat = vi.hoisted(() => ({ titulaire: "t_essai" as string | null }));
vi.mock("@/lib/clone-session", () => ({
  titulaireDe: async () => (etat.titulaire ? { utilisateur: "u1", lien: { titulaire: etat.titulaire, zone: "europe" } } : null),
}));

const porte = { appels: [] as { methode: string; chemin: string; corps?: unknown }[], statut: 200, reponse: {} as unknown };

beforeEach(() => {
  oublierSessions();
  etat.titulaire = "t_essai";
  porte.appels.length = 0;
  porte.statut = 200;
  porte.reponse = {};
  vi.stubEnv("CLONE_URL", "http://porte.test");
  vi.stubEnv("CLONE_JETON", "jeton-de-la-console-des-essais-32-caracteres-au-moins");
  vi.stubEnv("BETTER_AUTH_URL", "https://app.megga.ai");
  vi.stubGlobal("fetch", vi.fn(async (url: string, init: RequestInit) => {
    const u = new URL(url);
    if (u.pathname === "/interne/session") return Response.json({ jeton: "session-porte" });
    porte.appels.push({ methode: init.method ?? "GET", chemin: u.pathname + u.search, corps: init.body ? JSON.parse(String(init.body)) : undefined });
    return Response.json(porte.reponse, { status: porte.statut });
  }));
});
afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

const ecrit = (chemin: string, corps: unknown, origine = "https://app.megga.ai") =>
  new Request(`https://app.megga.ai${chemin}`, { method: "POST", headers: { "content-type": "application/json", origin: origine }, body: JSON.stringify(corps) });

describe("le fil de l'accueil", () => {
  it("lit les cartes de la porte, champ par champ, et rien d'autre", () => {
    expect(carteDe('{"genre":"compte","service":"gmail"}')).toEqual({ genre: "compte", service: "gmail" });
    expect(carteDe({ genre: "mission", id: 3 })).toEqual({ genre: "mission", id: 3 });
    expect(carteDe({ genre: "autonomie", domaine: "mails", suggestion: "proposer" })).toEqual({ genre: "autonomie", domaine: "mails", suggestion: "proposer" });
    for (const v of ['{"genre":"compte","service":"outlook"}', { genre: "mission", id: -1 }, { genre: "autonomie", domaine: "memoire", suggestion: "agir" }, "pas du json", null])
      expect(carteDe(v)).toBeNull();
  });

  it("relit la conversation gardée par la porte : les bulles, et les cartes à leur place", () => {
    const messages = versMessages([
      { id: 1, auteur: "clone", canal: "accueil", texte: "Bonjour Camille.", le: "" },
      { id: 2, auteur: "titulaire", canal: "accueil", texte: "Je déteste relancer les factures.", le: "" },
      { id: 3, auteur: "clone", canal: "accueil", texte: "C'est noté.", le: "", cartes: [{ genre: "mission", id: 1 }, { genre: "inconnue" }] },
      { id: 4, auteur: "clone", canal: "accueil", texte: "", le: "", cartes: [{ genre: "compte", service: "gmail" }] },
    ]);
    const els = elements(messages);
    expect(els.map((e) => (e.genre === "bulle" ? `${e.role}:${e.texte}` : `carte:${e.carte.genre}`))).toEqual([
      "assistant:Bonjour Camille.",
      "user:Je déteste relancer les factures.",
      "carte:mission",
      "assistant:C'est noté.",
      "carte:compte",
    ]);
    // Un résultat d'outil qui n'est pas une carte (un autre outil) ne s'affiche pas.
    expect(elements([{ id: "a", role: "assistant", toolCalls: [{ id: "x", function: { name: "autre" } }] }, { id: "b", role: "tool", toolCallId: "x", content: '{"genre":"portrait"}' }])).toEqual([]);
  });

  it("n'active que la dernière carte de chaque genre et de chaque objet", () => {
    const els = elements(
      versMessages([
        { id: 1, auteur: "clone", canal: "accueil", texte: "", le: "", cartes: [{ genre: "portrait" }, { genre: "autonomie", domaine: "mails", suggestion: "proposer" }] },
        { id: 2, auteur: "clone", canal: "accueil", texte: "", le: "", cartes: [{ genre: "portrait" }, { genre: "autonomie", domaine: "agenda", suggestion: "proposer" }] },
      ]),
    );
    const a = actives(els);
    expect(els.filter((e) => a.has(e.id)).map((e) => (e.genre === "carte" ? JSON.stringify(e.carte) : ""))).toEqual([
      '{"genre":"autonomie","domaine":"mails","suggestion":"proposer"}',
      '{"genre":"portrait"}',
      '{"genre":"autonomie","domaine":"agenda","suggestion":"proposer"}',
    ]);
  });
});

describe("les routes de l'accueil", () => {
  it("au titulaire de la session seul, et une écriture seulement depuis la console", async () => {
    etat.titulaire = null;
    expect((await lireAccueil(new Request("https://app.megga.ai/api/clone/accueil"))).status).toBe(401);
    etat.titulaire = "t_essai";
    expect((await lien(ecrit("/api/clone/comptes/lien", { service: "gmail" }, "https://pirate.example"))).status).toBe(403);
    expect((await regler(ecrit("/api/clone/autonomie", { domaine: "mails", niveau: "agir" }, "https://pirate.example"))).status).toBe(403);
    expect(porte.appels).toEqual([]);
  });

  it("le lien de Google : seulement un service connu, seulement une adresse de Google", async () => {
    expect((await lien(ecrit("/api/clone/comptes/lien", { service: "outlook" }))).status).toBe(400);
    porte.reponse = { url: "https://accounts.google.com/o/oauth2/v2/auth?state=x" };
    const r = await lien(ecrit("/api/clone/comptes/lien", { service: "gmail" }));
    expect(await r.json()).toEqual({ url: "https://accounts.google.com/o/oauth2/v2/auth?state=x" });
    expect(porte.appels.at(-1)).toEqual({ methode: "POST", chemin: "/comptes/lien", corps: { service: "gmail" } });
    porte.reponse = { url: "https://pirate.example/" };
    expect((await lien(ecrit("/api/clone/comptes/lien", { service: "gmail" }))).status).toBe(503);
    porte.statut = 400;
    expect(await (await lien(ecrit("/api/clone/comptes/lien", { service: "gmail" }))).json()).toEqual({ erreur: TC.erreurBranchement });
  });

  it("le retour de Google : le code et l'état à la porte, puis l'espace du clone", async () => {
    let r = await retourGoogle(new Request("https://app.megga.ai/api/clone/google?code=abc&state=etat-1&scope=x"));
    expect(r.status).toBe(303);
    expect(r.headers.get("location")).toBe("https://app.megga.ai/clone?compte=branche");
    expect(porte.appels).toEqual([{ methode: "POST", chemin: "/comptes/retour", corps: { code: "abc", etat: "etat-1" } }]);
    // Refusé chez Google, ou par la porte (accès décoché, autre compte) : rien n'est branché, et on le dit.
    r = await retourGoogle(new Request("https://app.megga.ai/api/clone/google?error=access_denied&state=etat-1"));
    expect(r.headers.get("location")).toBe("https://app.megga.ai/clone?compte=refuse");
    porte.statut = 400;
    r = await retourGoogle(new Request("https://app.megga.ai/api/clone/google?code=abc&state=etat-2"));
    expect(r.headers.get("location")).toBe("https://app.megga.ai/clone?compte=refuse");
    porte.statut = 500;
    r = await retourGoogle(new Request("https://app.megga.ai/api/clone/google?code=abc&state=etat-3"));
    expect(r.headers.get("location")).toBe("https://app.megga.ai/clone?compte=erreur");
    // Sans session : la connexion, et rien n'est remis à la porte.
    etat.titulaire = null;
    porte.appels.length = 0;
    r = await retourGoogle(new Request("https://app.megga.ai/api/clone/google?code=abc&state=etat-4"));
    expect(r.headers.get("location")).toBe("https://app.megga.ai/connexion");
    expect(porte.appels).toEqual([]);
  });

  it("le portrait corrigé d'un geste, et le curseur d'un domaine", async () => {
    expect((await corriger(ecrit("/api/clone/portrait", { genre: "mission", id: 4, valeur: "acceptee" }))).status).toBe(200);
    expect((await corriger(ecrit("/api/clone/portrait", { genre: "fait", id: 2, supprimer: true }))).status).toBe(200);
    expect((await corriger(ecrit("/api/clone/portrait", { genre: "secret", id: 2, supprimer: true }))).status).toBe(400);
    expect((await corriger(ecrit("/api/clone/portrait", { genre: "fait", id: 0, supprimer: true }))).status).toBe(400);
    porte.reponse = { mails: "agir", agenda: "proposer", administratif: "proposer" };
    expect(await (await regler(ecrit("/api/clone/autonomie", { domaine: "mails", niveau: "agir" }))).json()).toEqual({ autonomie: porte.reponse });
    expect((await regler(ecrit("/api/clone/autonomie", { domaine: "memoire", niveau: "agir" }))).status).toBe(400);
    expect(porte.appels).toEqual([
      { methode: "POST", chemin: "/portrait/corriger", corps: { genre: "mission", id: 4, valeur: "acceptee" } },
      { methode: "POST", chemin: "/portrait/corriger", corps: { genre: "fait", id: 2, supprimer: true } },
      { methode: "PUT", chemin: "/autonomie/domaine", corps: { domaine: "mails", niveau: "agir" } },
    ]);
  });
});
