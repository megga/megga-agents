import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { GET as lireAccueil } from "@/app/api/clone/accueil/route";
import { POST as regler } from "@/app/api/clone/autonomie/route";
import { POST as lien } from "@/app/api/clone/comptes/lien/route";
import { POST as debrancher } from "@/app/api/clone/comptes/debrancher/route";
import { GET as retourGoogle } from "@/app/api/clone/google/route";
import { GET as retourMicrosoft } from "@/app/api/clone/microsoft/route";
import { POST as corriger } from "@/app/api/clone/portrait/route";
import { oublierSessions } from "@/lib/clone";
import { TC } from "@/lib/textes-clone";

// Les routes qui parlent à la porte au nom du titulaire seul (lot C2.3, puis C2.4 et C4.5) : l'état du clone, le lien de Google,
// son retour, les corrections du portrait, le curseur. La porte est simulée. L'accueil conversationnel n'est plus (lot 6, Q12).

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

// Les accords (lib/accords.ts) : la base n'est pas ouverte ici, on note ce que les routes en demandent.
const accords = vi.hoisted(() => ({ notes: [] as unknown[][], retraits: [] as unknown[][], panne: false }));
vi.mock("@/lib/base", () => ({ pret: async () => ({}) }));
vi.mock("@/lib/accords", () => ({
  noterAccords: async (_b: unknown, ...a: unknown[]) => {
    if (accords.panne) throw new Error("base en panne");
    accords.notes.push(a);
  },
  retirerAccord: async (_b: unknown, ...a: unknown[]) => {
    if (accords.panne) throw new Error("base en panne");
    accords.retraits.push(a);
  },
}));

const porte = { appels: [] as { methode: string; chemin: string; corps?: unknown }[], statut: 200, reponse: {} as unknown };

beforeEach(() => {
  oublierSessions();
  etat.titulaire = "t_essai";
  porte.appels.length = 0;
  porte.statut = 200;
  porte.reponse = {};
  accords.notes.length = 0;
  accords.retraits.length = 0;
  accords.panne = false;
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

describe("les routes de l'accueil", () => {
  it("au titulaire de la session seul, et une écriture seulement depuis la console", async () => {
    etat.titulaire = null;
    expect((await lireAccueil(new Request("https://app.megga.ai/api/clone/accueil"))).status).toBe(401);
    etat.titulaire = "t_essai";
    expect((await lien(ecrit("/api/clone/comptes/lien", { service: "gmail", accord: true }, "https://pirate.example"))).status).toBe(403);
    expect((await regler(ecrit("/api/clone/autonomie", { domaine: "mails", niveau: "agir" }, "https://pirate.example"))).status).toBe(403);
    expect((await corriger(ecrit("/api/clone/portrait", { genre: "fait", id: 2, supprimer: true }, "https://pirate.example"))).status).toBe(403);
    expect(porte.appels).toEqual([]);
  });

  it("le lien de Google : seulement un service connu, seulement une adresse de Google", async () => {
    expect((await lien(ecrit("/api/clone/comptes/lien", { service: "dropbox" }))).status).toBe(400);
    porte.reponse = { url: "https://accounts.google.com/o/oauth2/v2/auth?state=x" };
    const r = await lien(ecrit("/api/clone/comptes/lien", { service: "gmail", accord: true }));
    expect(await r.json()).toEqual({ url: "https://accounts.google.com/o/oauth2/v2/auth?state=x" });
    // L'accord n'a rien à faire chez la porte : il reste à la console.
    expect(porte.appels.at(-1)).toEqual({ methode: "POST", chemin: "/comptes/lien", corps: { service: "gmail" } });
    porte.reponse = { url: "https://pirate.example/" };
    expect((await lien(ecrit("/api/clone/comptes/lien", { service: "gmail", accord: true }))).status).toBe(503);
    // Le même début de texte, une autre origine : refusé.
    porte.reponse = { url: "https://accounts.google.com.pirate.example/o/oauth2/v2/auth" };
    expect((await lien(ecrit("/api/clone/comptes/lien", { service: "gmail", accord: true }))).status).toBe(503);
    porte.statut = 400;
    expect(await (await lien(ecrit("/api/clone/comptes/lien", { service: "gmail", accord: true }))).json()).toEqual({ erreur: TC.erreurBranchement });
  });

  it("une boîte mail (Gmail, Outlook) : l'accord exprès d'abord, gardé par la console, aussi pour agir ; pas pour l'agenda", async () => {
    porte.reponse = { url: "https://accounts.google.com/o/oauth2/v2/auth?state=x" };
    // Sans la case cochée (ou une valeur qui n'est pas vrai) : refusé, rien ne part, rien n'est noté.
    for (const accord of [undefined, false, "oui"]) {
      const r = await lien(ecrit("/api/clone/comptes/lien", { service: "gmail", accord }));
      expect([r.status, await r.json()]).toEqual([400, { erreur: TC.erreurChamps }]);
    }
    expect((await lien(ecrit("/api/clone/comptes/lien", { service: "outlook" }))).status).toBe(400);
    expect(porte.appels).toEqual([]);
    expect(accords.notes).toEqual([]);
    // Avec la case : l'accord est noté pour ce compte, une fois l'adresse du fournisseur vérifiée.
    expect((await lien(ecrit("/api/clone/comptes/lien", { service: "gmail", accord: true }))).status).toBe(200);
    expect(accords.notes).toEqual([["u1", ["boite"]]]);
    // L'autorisation d'agir rouvre la boîte : la case aussi.
    accords.notes.length = 0;
    porte.appels.length = 0;
    expect((await lien(ecrit("/api/clone/comptes/lien", { service: "gmail", ecriture: true }))).status).toBe(400);
    expect(porte.appels).toEqual([]);
    expect((await lien(ecrit("/api/clone/comptes/lien", { service: "gmail", ecriture: true, accord: true }))).status).toBe(200);
    expect(accords.notes).toEqual([["u1", ["boite"]]]);
    // L'agenda : aucun accord demandé ni noté.
    accords.notes.length = 0;
    expect((await lien(ecrit("/api/clone/comptes/lien", { service: "google_agenda" }))).status).toBe(200);
    expect(accords.notes).toEqual([]);
    // Une adresse refusée (pas celle du fournisseur) ou un refus de la porte : rien n'est noté.
    porte.reponse = { url: "https://pirate.example/" };
    expect((await lien(ecrit("/api/clone/comptes/lien", { service: "gmail", accord: true }))).status).toBe(503);
    porte.statut = 400;
    expect((await lien(ecrit("/api/clone/comptes/lien", { service: "gmail", accord: true }))).status).toBe(400);
    expect(accords.notes).toEqual([]);
    porte.statut = 200;
    porte.reponse = { url: "https://accounts.google.com/o/oauth2/v2/auth?state=x" };
    // La base en panne : l'accord n'est pas noté, l'adresse du fournisseur n'est pas rendue.
    accords.panne = true;
    const r = await lien(ecrit("/api/clone/comptes/lien", { service: "gmail", accord: true }));
    expect([r.status, await r.json()]).toEqual([503, { erreur: TC.erreurGenerale }]);
  });

  it("le retour de Google : le code et l'état à la porte, puis les Applications des Réglages", async () => {
    let r = await retourGoogle(new Request("https://app.megga.ai/api/clone/google?code=abc&state=etat-1&scope=x"));
    expect(r.status).toBe(303);
    expect(r.headers.get("location")).toBe("https://app.megga.ai/clone/reglages/applications?compte=branche");
    expect(porte.appels).toEqual([{ methode: "POST", chemin: "/comptes/retour", corps: { code: "abc", etat: "etat-1" } }]);
    // Refusé chez Google, ou par la porte (accès décoché, autre compte) : rien n'est branché, et on le dit.
    r = await retourGoogle(new Request("https://app.megga.ai/api/clone/google?error=access_denied&state=etat-1"));
    expect(r.headers.get("location")).toBe("https://app.megga.ai/clone/reglages/applications?compte=refuse");
    porte.statut = 400;
    r = await retourGoogle(new Request("https://app.megga.ai/api/clone/google?code=abc&state=etat-2"));
    expect(r.headers.get("location")).toBe("https://app.megga.ai/clone/reglages/applications?compte=refuse");
    porte.statut = 500;
    r = await retourGoogle(new Request("https://app.megga.ai/api/clone/google?code=abc&state=etat-3"));
    expect(r.headers.get("location")).toBe("https://app.megga.ai/clone/reglages/applications?compte=erreur");
    // Sans session : la connexion, et rien n'est remis à la porte.
    etat.titulaire = null;
    porte.appels.length = 0;
    r = await retourGoogle(new Request("https://app.megga.ai/api/clone/google?code=abc&state=etat-4"));
    expect(r.headers.get("location")).toBe("https://app.megga.ai/connexion");
    expect(porte.appels).toEqual([]);
  });

  it("Mes comptes (lot C2.4) : le retour de Google mène aux Applications et efface un ancien témoin ; débrancher dit si Google l'a confirmé", async () => {
    porte.reponse = { url: "https://accounts.google.com/o/oauth2/v2/auth?state=x" };
    // Plus aucun témoin posé par le lien (lot 6) : le retour mène toujours au même écran.
    const r = await lien(ecrit("/api/clone/comptes/lien", { service: "google_agenda" }));
    expect(r.headers.get("set-cookie")).toBeNull();
    const retour = await retourGoogle(new Request("https://app.megga.ai/api/clone/google?code=abc&state=e", { headers: { cookie: "autre=1; clone-retour=comptes" } }));
    expect(retour.headers.get("location")).toBe("https://app.megga.ai/clone/reglages/applications?compte=branche");
    expect(retour.headers.get("set-cookie")).toMatch(/^clone-retour=; .*Max-Age=0/);

    // Un autre témoin, ou aucun : les Applications aussi, le seul écran d'où une boîte se connecte.
    const ailleurs = await retourGoogle(new Request("https://app.megga.ai/api/clone/google?code=abc&state=e", { headers: { cookie: "clone-retour=autre" } }));
    expect(ailleurs.headers.get("location")).toBe("https://app.megga.ai/clone/reglages/applications?compte=branche");

    porte.reponse = { revoque: true };
    expect(await (await debrancher(ecrit("/api/clone/comptes/debrancher", {}))).json()).toEqual({ revoque: true });
    // L'accord exprès de la boîte est retiré avec elle.
    expect(accords.retraits).toEqual([["u1", "boite"]]);
    porte.reponse = { revoque: false };
    expect(await (await debrancher(ecrit("/api/clone/comptes/debrancher", {}))).json()).toEqual({ revoque: false });
    expect(porte.appels.at(-1)).toEqual({ methode: "DELETE", chemin: "/comptes/google", corps: undefined });
    // Un retrait mal noté (la base en panne) ne défait pas la déconnexion faite à la porte.
    accords.panne = true;
    expect(await (await debrancher(ecrit("/api/clone/comptes/debrancher", {}))).json()).toEqual({ revoque: false });
    accords.panne = false;
    expect((await debrancher(ecrit("/api/clone/comptes/debrancher", {}, "https://pirate.example"))).status).toBe(403);
    porte.statut = 400;
    accords.retraits.length = 0;
    expect((await debrancher(ecrit("/api/clone/comptes/debrancher", {}))).status).toBe(400);
    // Plus de boîte chez ce fournisseur (refus 400 de la porte) : l'accord est retiré aussi.
    expect(accords.retraits).toEqual([["u1", "boite"]]);
    accords.retraits.length = 0;
    porte.statut = 500;
    expect((await debrancher(ecrit("/api/clone/comptes/debrancher", {}))).status).toBe(503);
    // Une porte en panne : rien n'est sûr, rien n'est retiré.
    expect(accords.retraits).toEqual([]);
    etat.titulaire = null;
    expect((await debrancher(ecrit("/api/clone/comptes/debrancher", {}))).status).toBe(401);
    // Sans session, le retour de Google mène à la connexion et efface aussi le témoin.
    const sansSession = await retourGoogle(new Request("https://app.megga.ai/api/clone/google?code=abc&state=e", { headers: { cookie: "clone-retour=comptes" } }));
    expect(sansSession.headers.get("location")).toBe("https://app.megga.ai/connexion");
    expect(sansSession.headers.get("set-cookie")).toMatch(/^clone-retour=; .*Max-Age=0/);
  });

  it("Outlook (lot C4.5 du clone) : seulement une adresse de Microsoft, son propre retour, débrancher Microsoft", async () => {
    porte.reponse = { url: "https://login.microsoftonline.com/common/oauth2/v2.0/authorize?state=x" };
    const r = await lien(ecrit("/api/clone/comptes/lien", { service: "outlook", accord: true }));
    expect(await r.json()).toEqual({ url: "https://login.microsoftonline.com/common/oauth2/v2.0/authorize?state=x" });
    expect(r.headers.get("set-cookie")).toBeNull();
    // Une adresse de Google pour un service de Microsoft, ou l'inverse : refusée.
    porte.reponse = { url: "https://accounts.google.com/o/oauth2/v2/auth?state=x" };
    expect((await lien(ecrit("/api/clone/comptes/lien", { service: "outlook_agenda" }))).status).toBe(503);
    porte.reponse = { url: "https://login.microsoftonline.com/common/oauth2/v2.0/authorize?state=x" };
    expect((await lien(ecrit("/api/clone/comptes/lien", { service: "gmail", accord: true }))).status).toBe(503);
    porte.reponse = { url: "https://login.microsoftonline.com.pirate.example/common" };
    expect((await lien(ecrit("/api/clone/comptes/lien", { service: "outlook", accord: true }))).status).toBe(503);
    porte.appels.length = 0;
    porte.reponse = {};
    const retour = await retourMicrosoft(new Request("https://app.megga.ai/api/clone/microsoft?code=abc&state=e", { headers: { cookie: "clone-retour=comptes" } }));
    expect(retour.headers.get("location")).toBe("https://app.megga.ai/clone/reglages/applications?compte=branche");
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
