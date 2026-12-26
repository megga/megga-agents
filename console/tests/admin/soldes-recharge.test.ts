import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { POST } from "@/app/api/admin/sante/soldes/google/recharges/route";
import { peutSaisirRecharge } from "@/lib/admin/acces";
import { lireJournal } from "@/lib/admin/journal";
import { TA } from "@/lib/admin/textes";
import type { Base } from "@/lib/donnees/base";
import { acces, baseEssai, membre } from "./aides";

// Santé, « Saisir une recharge » du solde estimé de Google : la fenêtre envoie ce qui est tapé, la route le lit comme elle,
// le passe à la porte du clone et laisse une ligne au journal (le jour, jamais le montant). Le « + » de la toile n'est retiré
// qu'au rôle Lecture : Administration, Exploitation et Finance saisissent, sur un périmètre complet. La porte est simulée.

const etat = vi.hoisted(() => ({ db: undefined as unknown as Base }));
vi.mock("@/lib/base", async (original) => ({
  ...(await original<typeof import("@/lib/base")>()),
  pret: async () => etat.db,
  donnees: () => etat.db,
}));
vi.mock("@/lib/auth", async (original) => ({
  ...(await original<typeof import("@/lib/auth")>()),
  sessionDe: async (r: Request) => {
    const qui = r.headers.get("x-essai-qui");
    return qui ? { user: { id: qui, email: `${qui}@megga.test`, name: qui } } : null;
  },
}));

const porte = { appels: [] as { url: string; methode: string; auth: string | null; corps: unknown }[], statut: 201 };

const requete = (qui: string | null, corps: unknown, origine = "http://localhost") =>
  new Request("http://localhost/api/admin/sante/soldes/google/recharges", {
    method: "POST",
    headers: { ...(origine ? { origin: origine } : {}), ...(qui ? { "x-essai-qui": qui } : {}) },
    body: typeof corps === "string" ? corps : JSON.stringify(corps),
  });
const sans = { params: Promise.resolve({}) };
const journal = async () => (await lireJournal(etat.db, acces({ superadmin: true }), { page: 1 })).lignes;
const BON = { montant: "50,25", date: "05.12.2026" };

beforeEach(async () => {
  porte.appels = [];
  porte.statut = 201;
  vi.stubEnv("CLONE_URL", "http://porte.test");
  vi.stubEnv("CLONE_ADMIN_JETON", "jeton-porte");
  vi.stubGlobal("fetch", vi.fn(async (url: string, init: RequestInit = {}) => {
    const h = (init.headers ?? {}) as Record<string, string>;
    porte.appels.push({ url, methode: init.method ?? "GET", auth: h.authorization ?? null, corps: init.body ? JSON.parse(String(init.body)) : null });
    return porte.statut === 201
      ? Response.json({ id: "google", unite: "USD", restant: 50.25, reference: 50.25, estime: true, releve_le: "2026-12-13T10:00:00Z", recharges: 1 }, { status: 201 })
      : new Response(null, { status: porte.statut });
  }));
  etat.db = await baseEssai();
  await membre(etat.db, { utilisateur: "chef", role: "administration" });
  await membre(etat.db, { utilisateur: "exploitation", role: "exploitation" });
  await membre(etat.db, { utilisateur: "finance", role: "finance" });
  await membre(etat.db, { utilisateur: "lecture", role: "lecture" });
  await membre(etat.db, { utilisateur: "limite", role: "exploitation", perimetre: ["garage-essai"] });
  // Le jour des essais : le 13.12.2026.
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date("2026-12-13T10:00:00Z"));
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

describe("saisir une recharge Google depuis Santé", () => {
  it("passe { montant, date AAAA-MM-JJ } à la porte, sous /interne/admin, avec son jeton ; répond ok", async () => {
    const r = await POST(requete("exploitation", BON), sans);
    expect([r.status, await r.json()]).toEqual([200, { ok: true }]);
    expect(porte.appels).toEqual([
      { url: "http://porte.test/interne/admin/soldes/google/recharges", methode: "POST", auth: "Bearer jeton-porte", corps: { montant: 50.25, date: "2026-12-05" } },
    ]);
  });

  it("Administration, Exploitation et Finance saisissent ; Lecture et un périmètre limité, non", async () => {
    for (const qui of ["chef", "exploitation", "finance"]) expect((await POST(requete(qui, BON), sans)).status, qui).toBe(200);
    expect(porte.appels).toHaveLength(3);
    for (const qui of ["lecture", "limite"]) {
      const r = await POST(requete(qui, BON), sans);
      expect([qui, r.status, (await r.json()).erreur]).toEqual([qui, 403, TA.sansDroit]);
    }
    expect(porte.appels).toHaveLength(3);
  });

  it("peutSaisirRecharge : l'un des deux droits, sur un périmètre complet", () => {
    expect(peutSaisirRecharge(acces({ droits: ["alertes.regler"] }))).toBe(true);
    expect(peutSaisirRecharge(acces({ droits: ["tarifs.regler"] }))).toBe(true);
    expect(peutSaisirRecharge(acces({ droits: ["clients.voir", "comptes.voir"] }))).toBe(false);
    expect(peutSaisirRecharge(acces({ droits: ["alertes.regler"], perimetre: ["garage-essai"] }))).toBe(false);
    expect(peutSaisirRecharge(acces({ droits: ["tarifs.regler"], perimetre: ["garage-essai"] }))).toBe(false);
    expect(peutSaisirRecharge(acces({ superadmin: true }))).toBe(true);
  });

  it("refuse (400) un montant nul, négatif, illisible ou à trois décimales, sans rien envoyer à la porte", async () => {
    for (const montant of ["", "0", "-5", "abc", "5,123", "1000000", 0, null, true]) {
      const r = await POST(requete("finance", { ...BON, montant }), sans);
      expect([String(montant), r.status, (await r.json()).erreur]).toEqual([String(montant), 400, TA.rechargeInvalide]);
    }
    expect(porte.appels).toEqual([]);
  });

  it("refuse (400) un jour futur, trop ancien, inexistant ou d'une autre forme", async () => {
    for (const date of ["14.12.2026", "01.01.2027", "07.11.2025", "31.02.2026", "2026-12-05", "5.12.2026", "", null, 20261205]) {
      const r = await POST(requete("finance", { ...BON, date }), sans);
      expect([String(date), r.status]).toEqual([String(date), 400]);
    }
    // aujourd'hui, et le dernier jour admis (400 jours en arrière), passent
    expect((await POST(requete("finance", { ...BON, date: "13.12.2026" }), sans)).status).toBe(200);
    expect((await POST(requete("finance", { ...BON, date: "08.11.2025" }), sans)).status).toBe(200);
    expect(porte.appels).toHaveLength(2);
  });

  it("le jour est le jour UTC, celui de la porte : minuit passé à Zurich, le lendemain n'est pas encore admis", async () => {
    vi.setSystemTime(new Date("2026-12-12T23:30:00Z")); // le 13.12 à 00:30 à Zurich, encore le 12.12 pour la porte
    expect((await POST(requete("finance", { ...BON, date: "12.12.2026" }), sans)).status).toBe(200);
    expect((await POST(requete("finance", { ...BON, date: "13.12.2026" }), sans)).status).toBe(400);
  });

  it("refuse (400) un corps qui n'est pas un objet ou qui n'est pas du JSON", async () => {
    for (const corps of [[], "ceci n'est pas du JSON {", "null", "5"]) expect((await POST(requete("finance", corps), sans)).status, String(corps)).toBe(400);
    expect(porte.appels).toEqual([]);
  });

  it("401 sans session, 404 hors de l'équipe, 403 sans l'origine de la console", async () => {
    expect((await POST(requete(null, BON), sans)).status).toBe(401);
    expect((await POST(requete("inconnu", BON), sans)).status).toBe(404);
    expect((await POST(requete("finance", BON, "http://autre.test"), sans)).status).toBe(403);
    expect(porte.appels).toEqual([]);
  });

  it("la porte qui répond mal ou pas du tout : 502 ; non branchée : 503 ; rien n'est dit de la recharge", async () => {
    porte.statut = 500;
    expect((await POST(requete("finance", BON), sans)).status).toBe(502);
    porte.statut = 404; // une porte d'avant, sans la route
    expect((await POST(requete("finance", BON), sans)).status).toBe(502);
    vi.stubEnv("CLONE_URL", "");
    expect((await POST(requete("finance", BON), sans)).status).toBe(503);
  });

  it("laisse une ligne au journal : le jour de la recharge, jamais son montant ; un refus y laisse sa trace", async () => {
    await POST(requete("finance", BON), sans);
    await POST(requete("finance", { ...BON, montant: "0" }), sans);
    await POST(requete("lecture", BON), sans);
    const l = await journal();
    expect(l.map((x) => [x.qui, x.action, x.cible, x.resultat])).toEqual([
      ["lecture", "soldes.recharge", "fournisseur:google", "refuse 403"],
      ["finance", "soldes.recharge", "fournisseur:google", "refuse 400"],
      ["finance", "soldes.recharge", "fournisseur:google", "ok"],
    ]);
    const ok = l.find((x) => x.resultat === "ok")!;
    expect(ok.detail).toEqual({ date: "2026-12-05" });
    expect(JSON.stringify(l)).not.toMatch(/50[.,]25/);
  });
});
