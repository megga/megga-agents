import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { GET as lireAccueil } from "@/app/api/clone/accueil/route";
import { GET as copilotkitLire, POST as copilotkit } from "@/app/api/clone/copilotkit/[[...chemin]]/route";
import { POST as regler } from "@/app/api/clone/autonomie/route";
import { POST as lien } from "@/app/api/clone/comptes/lien/route";
import { POST as debrancher } from "@/app/api/clone/comptes/debrancher/route";
import { GET as retourGoogle } from "@/app/api/clone/google/route";
import { GET as retourMicrosoft } from "@/app/api/clone/microsoft/route";
import { POST as corriger } from "@/app/api/clone/portrait/route";
import { oublierSessions } from "@/lib/clone";
import { actives, carteDe, elements, versMessages } from "@/lib/clone-accueil";
import { TC } from "@/lib/textes-clone";

// L'accueil du clone dans la console (lot C2.3) : les cartes lues, le fil relu à la porte, et les routes qui parlent à la
// porte au nom du titulaire seul (le lien de Google, son retour, les corrections du portrait, le curseur). La porte est simulée.

const etat = vi.hoisted(() => ({ titulaire: "t_essai" as string | null }));
vi.mock("@/lib/clone-session", () => {
  const titulaireDe = async () => (etat.titulaire ? { utilisateur: "u1", lien: { titulaire: etat.titulaire, zone: "europe" } } : null);
  // Comme la vraie : le compte que l'écran dit doit être celui de la session.
  const titulaireDuCompte = async (r: Request, exige = false) => {
    const compte = r.headers.get("x-megga-compte");
    if (exige && compte === null) return null;
    const t = await titulaireDe();
    return t && (compte === null || compte === t.utilisateur) ? t : null;
  };
  return { titulaireDe, titulaireDuCompte };
});

const porte = { appels: [] as { methode: string; chemin: string; corps?: unknown }[], statut: 200, reponse: {} as unknown };

beforeEach(() => {
  oublierSessions();
  etat.titulaire = "t_essai";
  porte.appels.length = 0;
  porte.statut = 200;
  porte.reponse = {};
  vi.stubEnv("CLONE_URL", "http://porte.test");
  vi.stubEnv("CLONE_JETON", "jeton-de-la-console-des-essais-32-caracteres-au-moins");
  // L'admin et l'espace client : deux adresses de la même console.
  vi.stubEnv("BETTER_AUTH_URL", "https://console.megga.ai");
  vi.stubEnv("APP_URL", "https://app.megga.ai");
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
    for (const v of ['{"genre":"compte","service":"dropbox"}', { genre: "mission", id: -1 }, { genre: "autonomie", domaine: "memoire", suggestion: "agir" }, "pas du json", null])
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

describe("la route de CopilotKit", () => {
  it("relaie le tour à la porte avec la session du titulaire, sans jamais la rendre au navigateur, et sans rien garder", async () => {
    porte.reponse = undefined;
    vi.stubGlobal("fetch", vi.fn(async (url: string, init: RequestInit) => {
      const u = new URL(url);
      // Une session par titulaire : chacune doit aller au clone de son titulaire, et à lui seul.
      if (u.pathname === "/interne/session") return Response.json({ jeton: `session-porte-secrete-${JSON.parse(String(init.body)).titulaire}` });
      porte.appels.push({ methode: init.method ?? "GET", chemin: u.pathname, corps: { autorisation: new Headers(init.headers).get("authorization"), corps: JSON.parse(String(init.body)) } });
      const ev = (e: object) => `data: ${JSON.stringify(e)}\n\n`;
      const flux = [ev({ type: "RUN_STARTED", threadId: "t", runId: "r" }), ev({ type: "TEXT_MESSAGE_START", messageId: "m", role: "assistant" }), ev({ type: "TEXT_MESSAGE_CONTENT", messageId: "m", delta: "Bonjour" }), ev({ type: "TEXT_MESSAGE_END", messageId: "m" }), ev({ type: "RUN_FINISHED", threadId: "t", runId: "r" })].join("");
      return new Response(flux, { headers: { "content-type": "text/event-stream" } });
    }));
    const tourDe = async (titulaire: string) => {
      etat.titulaire = titulaire;
      const r = await copilotkit(ecrit("/api/clone/copilotkit/agent/accueil/run", { threadId: "accueil-1", runId: "r1", messages: [{ id: "u1", role: "user", content: "Bonjour" }], tools: [], context: [], state: {}, forwardedProps: {} }));
      return { statut: r.status, texte: await r.text() };
    };
    // Deux titulaires, le même identifiant de fil : chacun a son tour (aucun fil gardé ni partagé dans la console).
    for (const t of ["t_a", "t_b"]) {
      const r = await tourDe(t);
      expect(r.statut).toBe(200);
      expect(r.texte).toContain("Bonjour");
      expect(r.texte).not.toContain("session-porte-secrete");
    }
    expect(porte.appels.map((a) => [a.chemin, (a.corps as { autorisation: string }).autorisation])).toEqual([
      ["/accueil/agui", "Bearer session-porte-secrete-t_a"],
      ["/accueil/agui", "Bearer session-porte-secrete-t_b"],
    ]);
    // Sans session de la console : rien, pas même la description de l'agent.
    etat.titulaire = null;
    expect((await copilotkitLire(new Request("https://app.megga.ai/api/clone/copilotkit/info"))).status).toBe(401);
  });
});

describe("les routes de l'accueil", () => {
  it("au titulaire de la session seul, et une écriture seulement depuis la console", async () => {
    etat.titulaire = null;
    expect((await lireAccueil(new Request("https://app.megga.ai/api/clone/accueil"))).status).toBe(401);
    etat.titulaire = "t_essai";
    expect((await lien(ecrit("/api/clone/comptes/lien", { service: "gmail" }, "https://pirate.example"))).status).toBe(403);
    expect((await regler(ecrit("/api/clone/autonomie", { domaine: "mails", niveau: "agir" }, "https://pirate.example"))).status).toBe(403);
    expect((await corriger(ecrit("/api/clone/portrait", { genre: "fait", id: 2, supprimer: true }, "https://pirate.example"))).status).toBe(403);
    expect((await copilotkit(ecrit("/api/clone/copilotkit/agent/accueil/run", { messages: [] }, "https://pirate.example"))).status).toBe(403);
    expect(porte.appels).toEqual([]);
  });

  it("le lien de Google : seulement un service connu, seulement une adresse de Google", async () => {
    expect((await lien(ecrit("/api/clone/comptes/lien", { service: "dropbox" }))).status).toBe(400);
    porte.reponse = { url: "https://accounts.google.com/o/oauth2/v2/auth?state=x" };
    const r = await lien(ecrit("/api/clone/comptes/lien", { service: "gmail" }));
    expect(await r.json()).toEqual({ url: "https://accounts.google.com/o/oauth2/v2/auth?state=x" });
    expect(porte.appels.at(-1)).toEqual({ methode: "POST", chemin: "/comptes/lien", corps: { service: "gmail" } });
    porte.reponse = { url: "https://pirate.example/" };
    expect((await lien(ecrit("/api/clone/comptes/lien", { service: "gmail" }))).status).toBe(503);
    // Le même début de texte, une autre origine : refusé.
    porte.reponse = { url: "https://accounts.google.com.pirate.example/o/oauth2/v2/auth" };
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

  it("Mes comptes (lot C2.4) : parti de l'écran, le retour de Google y ramène ; débrancher dit si Google l'a confirmé", async () => {
    porte.reponse = { url: "https://accounts.google.com/o/oauth2/v2/auth?state=x" };
    const r = await lien(ecrit("/api/clone/comptes/lien", { service: "google_agenda", depuis: "comptes" }));
    const temoin = r.headers.get("set-cookie") ?? "";
    expect(temoin).toMatch(/^clone-retour=comptes; Path=\/api\/clone\/google; Max-Age=600; HttpOnly; Secure; SameSite=Lax$/);
    // Depuis l'accueil, le témoin est effacé.
    expect((await lien(ecrit("/api/clone/comptes/lien", { service: "gmail" }))).headers.get("set-cookie")).toMatch(/^clone-retour=; .*Max-Age=0/);
    const retour = await retourGoogle(new Request("https://app.megga.ai/api/clone/google?code=abc&state=e", { headers: { cookie: "autre=1; clone-retour=comptes" } }));
    expect(retour.headers.get("location")).toBe("https://app.megga.ai/clone/comptes?compte=branche");
    expect(retour.headers.get("set-cookie")).toMatch(/^clone-retour=; .*Max-Age=0/);

    // Un autre témoin, ou aucun : retour à l'espace.
    const ailleurs = await retourGoogle(new Request("https://app.megga.ai/api/clone/google?code=abc&state=e", { headers: { cookie: "clone-retour=autre" } }));
    expect(ailleurs.headers.get("location")).toBe("https://app.megga.ai/clone?compte=branche");

    porte.reponse = { revoque: true };
    expect(await (await debrancher(ecrit("/api/clone/comptes/debrancher", {}))).json()).toEqual({ revoque: true });
    porte.reponse = { revoque: false };
    expect(await (await debrancher(ecrit("/api/clone/comptes/debrancher", {}))).json()).toEqual({ revoque: false });
    expect(porte.appels.at(-1)).toEqual({ methode: "DELETE", chemin: "/comptes/google", corps: undefined });
    expect((await debrancher(ecrit("/api/clone/comptes/debrancher", {}, "https://pirate.example"))).status).toBe(403);
    porte.statut = 400;
    expect((await debrancher(ecrit("/api/clone/comptes/debrancher", {}))).status).toBe(400);
    porte.statut = 500;
    expect((await debrancher(ecrit("/api/clone/comptes/debrancher", {}))).status).toBe(503);
    etat.titulaire = null;
    expect((await debrancher(ecrit("/api/clone/comptes/debrancher", {}))).status).toBe(401);
    // Sans session, le retour de Google mène à la connexion et efface aussi le témoin.
    const sansSession = await retourGoogle(new Request("https://app.megga.ai/api/clone/google?code=abc&state=e", { headers: { cookie: "clone-retour=comptes" } }));
    expect(sansSession.headers.get("location")).toBe("https://app.megga.ai/connexion");
    expect(sansSession.headers.get("set-cookie")).toMatch(/^clone-retour=; .*Max-Age=0/);
  });

  it("Outlook (lot C4.5 du clone) : seulement une adresse de Microsoft, son propre retour, débrancher Microsoft", async () => {
    porte.reponse = { url: "https://login.microsoftonline.com/common/oauth2/v2.0/authorize?state=x" };
    const r = await lien(ecrit("/api/clone/comptes/lien", { service: "outlook", depuis: "comptes" }));
    expect(await r.json()).toEqual({ url: "https://login.microsoftonline.com/common/oauth2/v2.0/authorize?state=x" });
    expect(r.headers.get("set-cookie")).toMatch(/^clone-retour=comptes; Path=\/api\/clone\/microsoft; Max-Age=600; HttpOnly; Secure; SameSite=Lax$/);
    // Une adresse de Google pour un service de Microsoft, ou l'inverse : refusée.
    porte.reponse = { url: "https://accounts.google.com/o/oauth2/v2/auth?state=x" };
    expect((await lien(ecrit("/api/clone/comptes/lien", { service: "outlook_agenda" }))).status).toBe(503);
    porte.reponse = { url: "https://login.microsoftonline.com/common/oauth2/v2.0/authorize?state=x" };
    expect((await lien(ecrit("/api/clone/comptes/lien", { service: "gmail" }))).status).toBe(503);
    porte.reponse = { url: "https://login.microsoftonline.com.pirate.example/common" };
    expect((await lien(ecrit("/api/clone/comptes/lien", { service: "outlook" }))).status).toBe(503);
    porte.appels.length = 0;
    porte.reponse = {};
    const retour = await retourMicrosoft(new Request("https://app.megga.ai/api/clone/microsoft?code=abc&state=e", { headers: { cookie: "clone-retour=comptes" } }));
    expect(retour.headers.get("location")).toBe("https://app.megga.ai/clone/comptes?compte=branche");
    expect(retour.headers.get("set-cookie")).toMatch(/^clone-retour=; Path=\/api\/clone\/microsoft; Max-Age=0/);
    expect(porte.appels).toEqual([{ methode: "POST", chemin: "/comptes/retour", corps: { code: "abc", etat: "e" } }]);
    porte.reponse = { revoque: true };
    expect(await (await debrancher(ecrit("/api/clone/comptes/debrancher", { fournisseur: "microsoft" }))).json()).toEqual({ revoque: true });
    expect(porte.appels.at(-1)).toEqual({ methode: "DELETE", chemin: "/comptes/microsoft", corps: undefined });
    expect((await debrancher(ecrit("/api/clone/comptes/debrancher", { fournisseur: "../admin" }))).status).toBe(400);
  });

  it("le portrait corrigé d'un geste, et le curseur d'un domaine", async () => {
    expect((await corriger(ecrit("/api/clone/portrait", { genre: "mission", id: 4, valeur: "acceptee" }))).status).toBe(200);
    expect((await corriger(ecrit("/api/clone/portrait", { genre: "fait", id: 2, supprimer: true }))).status).toBe(200);
    expect((await corriger(ecrit("/api/clone/portrait", { genre: "personne", id: 3, valeur: "  associée  " }))).status).toBe(200);
    expect((await corriger(ecrit("/api/clone/portrait", { genre: "secret", id: 2, supprimer: true }))).status).toBe(400);
    // Un secret refusé par la porte se dit comme tel.
    porte.statut = 400;
    porte.reponse = { erreur: "valeur invalide : un secret n'est jamais retenu" };
    expect(await (await corriger(ecrit("/api/clone/portrait", { genre: "fait", id: 2, valeur: "mdp : chat123" }))).json()).toEqual({ erreur: TC.erreurSecret });
    porte.statut = 200;
    porte.reponse = {};
    porte.appels.pop();
    expect((await corriger(ecrit("/api/clone/portrait", { genre: "fait", id: 0, supprimer: true }))).status).toBe(400);
    porte.reponse = { mails: "agir", agenda: "proposer", administratif: "proposer" };
    expect(await (await regler(ecrit("/api/clone/autonomie", { domaine: "mails", niveau: "agir" }))).json()).toEqual({ autonomie: porte.reponse });
    expect((await regler(ecrit("/api/clone/autonomie", { domaine: "memoire", niveau: "agir" }))).status).toBe(400);
    expect(porte.appels).toEqual([
      { methode: "POST", chemin: "/portrait/corriger", corps: { genre: "mission", id: 4, valeur: "acceptee" } },
      { methode: "POST", chemin: "/portrait/corriger", corps: { genre: "fait", id: 2, supprimer: true } },
      { methode: "POST", chemin: "/portrait/corriger", corps: { genre: "personne", id: 3, valeur: "associée" } },
      { methode: "PUT", chemin: "/autonomie/domaine", corps: { domaine: "mails", niveau: "agir" } },
    ]);
  });
});
