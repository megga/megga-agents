import { createHmac, randomBytes } from "node:crypto";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { POST as ouvrir } from "@/app/api/clone/support/route";
import { EcranAide } from "@/app/clone/(logiciel)/aide/ecran";
import { oublierSaisie } from "@/components/clone/etats";
import { identifiantSupportDe } from "@/lib/clone-support";
import type { Base } from "@/lib/donnees/base";
import { accesSupport, supportBranche } from "@/lib/support-en-ligne";
import { TC } from "@/lib/textes-clone";
import { baseEssai, compte } from "./admin/aides";

// Le support en ligne (Réglages, Aide) : le jeton signé du titulaire et ce qu'il dit de lui, la route qui le rend, le bouton
// de l'écran, son repli par e-mail, et les traces du Messenger effacées au départ. Rien ne part vers le réseau : le script du
// Messenger est un faux.

const etat = vi.hoisted(() => ({ db: undefined as unknown as Base, titulaire: "ondine" as string | null }));
vi.mock("@/lib/base", async (original) => ({ ...(await original<typeof import("@/lib/base")>()), pret: async () => etat.db, donnees: () => etat.db }));
vi.mock("@/lib/clone-session", () => ({
  titulaireDe: async () => (etat.titulaire ? { utilisateur: etat.titulaire, lien: { titulaire: "t_ondine1234", zone: "europe" } } : null),
}));

vi.mock("@/lib/auth-client", () => ({ authClient: { signOut: async () => ({}) } }));

// Tirée à chaque passage : aucune clé, même d'essai, dans le dépôt.
const CLE = randomBytes(30).toString("base64url");
const ENV = { INTERCOM_ESPACE: "essai123", INTERCOM_CLE_IDENTITE: CLE };
const lire = (morceau: string) => JSON.parse(Buffer.from(morceau, "base64url").toString()) as Record<string, unknown>;

afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

describe("le jeton du support", () => {
  const qui = { identifiant: "MG-7Q4K-2PXD", courriel: "ondine@exemple.fr", prenom: "Ondine", entreprise: false };

  it("signé en HS256 ; il ne dit que l'identifiant de support, l'adresse, le prénom et la sorte de client, pour une heure", () => {
    const a = accesSupport(qui, ENV, Date.parse("2027-01-01T10:00:00.900Z"))!;
    expect(a.espace).toBe("essai123");
    const [tete, charge, signature] = a.jeton.split(".");
    expect(lire(tete)).toEqual({ alg: "HS256", typ: "JWT" });
    const iat = Date.parse("2027-01-01T10:00:00Z") / 1000;
    expect(lire(charge)).toEqual({ user_id: "MG-7Q4K-2PXD", email: "ondine@exemple.fr", name: "Ondine", type_client: "Particulier", iat, exp: iat + 3600 });
    expect(signature).toBe(createHmac("sha256", CLE).update(`${tete}.${charge}`).digest("base64url"));
  });

  it("rien sans l'espace ou sans la clé, ni avec une valeur mal formée", () => {
    expect(supportBranche(ENV)).toBe(true);
    expect(supportBranche({ INTERCOM_ESPACE: " essai123 ", INTERCOM_CLE_IDENTITE: `${CLE}\n` })).toBe(true);
    for (const e of [{}, { INTERCOM_ESPACE: "essai123" }, { INTERCOM_CLE_IDENTITE: CLE }, { ...ENV, INTERCOM_ESPACE: "Essai/../1" }, { ...ENV, INTERCOM_ESPACE: "court" }, { ...ENV, INTERCOM_CLE_IDENTITE: "courte" }, { ...ENV, INTERCOM_CLE_IDENTITE: `${CLE} ${CLE}` }]) {
      expect(supportBranche(e), JSON.stringify(Object.keys(e))).toBe(false);
      expect(accesSupport(qui, e)).toBeNull();
    }
  });
});

describe("api/clone/support", () => {
  const demande = (origine = "https://app.megga.ai") => new Request("https://app.megga.ai/api/clone/support", { method: "POST", headers: { origin: origine } });

  beforeEach(async () => {
    etat.titulaire = "ondine";
    etat.db = await baseEssai();
    await compte(etat.db, { id: "ondine", courriel: "ondine@exemple.fr" });
    await etat.db.ecrire("INSERT INTO clone_compte (utilisateur, titulaire, zone, cree_le, prenom) VALUES ('ondine', 't_ondine1234', 'europe', 'x', 'Ondine')");
    vi.stubEnv("APP_URL", "https://app.megga.ai");
    for (const [nom, valeur] of Object.entries(ENV)) vi.stubEnv(nom, valeur);
  });

  it("l'espace et le jeton du titulaire, jamais gardés ; ni son compte, ni son clone, ni la clé", async () => {
    const r = await ouvrir(demande());
    expect(r.status).toBe(200);
    expect(r.headers.get("cache-control")).toBe("no-store");
    const texte = await r.text();
    const c = JSON.parse(texte) as { espace: string; jeton: string };
    expect(Object.keys(c).sort()).toEqual(["espace", "jeton"]);
    const charge = lire(c.jeton.split(".")[1]);
    expect(charge).toMatchObject({ user_id: await identifiantSupportDe(etat.db, "ondine"), email: "ondine@exemple.fr", name: "Ondine", type_client: "Particulier" });
    expect(Object.keys(charge).sort()).toEqual(["email", "exp", "iat", "name", "type_client", "user_id"]);
    for (const secret of [CLE, "t_ondine1234"]) expect(texte + JSON.stringify(charge)).not.toContain(secret);
  });

  it("sans session : 401 ; d'une autre origine : 403 ; sans clé : 404", async () => {
    expect((await ouvrir(demande("https://ailleurs.example"))).status).toBe(403);
    vi.stubEnv("INTERCOM_CLE_IDENTITE", "");
    expect((await ouvrir(demande())).status).toBe(404);
    etat.titulaire = null;
    const r = await ouvrir(demande());
    expect(r.status).toBe(401);
    expect(await r.json()).toEqual({ erreur: TC.erreurGenerale });
  });
});

describe("Réglages › Aide", () => {
  const rendu = (p: { contact: string | null; enLigne: boolean }) => renderToStaticMarkup(createElement(EcranAide, { identifiant: "MG-7Q4K-2PXD", ...p }));

  it("branché : un seul bouton, à côté de « Copier » ; l'adresse n'est pas un lien", () => {
    const html = rendu({ contact: "support@megga.ai", enLigne: true });
    expect(html.match(/Contacter le support/g)).toHaveLength(1);
    expect(html).toMatch(/Copier<\/button>.*<button type="button"[^>]*>Contacter le support<\/button>/);
    expect(html).not.toContain("mailto:");
    expect(html).not.toContain("Écrire à MEGGA");
  });

  it("pas branché : le même bouton ouvre l'e-mail ; ni l'un ni l'autre : pas de bouton", () => {
    expect(rendu({ contact: "support@megga.ai", enLigne: false })).toMatch(/<a href="mailto:support@megga\.ai"[^>]*>Contacter le support<\/a>/);
    const sans = rendu({ contact: null, enLigne: false });
    expect(sans).not.toContain("Contacter le support");
    expect(sans).toContain("Copier");
  });
});

describe("le Messenger dans la page", () => {
  /** Un navigateur réduit à ce que le module lit : les cookies et les stockages, le script posé, un faux Messenger. */
  function navigateur({ cookies = {}, script = "bon" as "bon" | "bloqué" | "muet" } = {}) {
    const jarre = new Map(Object.entries(cookies as Record<string, string>));
    const efface: string[] = [];
    const appels: unknown[][] = [];
    const scripts: string[] = [];
    const rappels: Record<string, (() => void)[]> = { onShow: [], onHide: [] };
    const stockage = (cles: string[]) => {
      const m = new Map(cles.map((c) => [c, "x"]));
      return Object.assign(Object.create({ getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => void m.set(k, v), removeItem: (k: string) => void m.delete(k), key: (i: number) => [...m.keys()][i] ?? null }), {
        get length() {
          return m.size;
        },
        cles: () => [...m.keys()],
      });
    };
    const local = stockage(["intercom.intercom-state-essai123", "clone-theme"]);
    const session = stockage(["intercom.autre", "clone-a-bientot"]);
    const f: Record<string, unknown> & { Intercom?: (...a: unknown[]) => void } = { location: { replace: vi.fn(), assign: vi.fn() }, addEventListener: (nom: string, g: () => void) => void (nom === "pagehide" && partir.push(g)) };
    const partir: (() => void)[] = [];
    const messenger = (...a: unknown[]) => {
      appels.push(a);
      if (a[0] === "onShow" || a[0] === "onHide") rappels[a[0]].push(a[1] as () => void);
      if (a[0] === "show" && script === "bon") for (const r of rappels.onShow) r();
    };
    const racine = { dataset: { themeClone: "sombre" }, classList: { contains: () => false, add: () => {} } };
    vi.stubGlobal("window", f);
    vi.stubGlobal("location", { hostname: "app.megga.ai" });
    vi.stubGlobal("navigator", { onLine: true });
    vi.stubGlobal("matchMedia", () => ({ matches: true }));
    vi.stubGlobal("localStorage", local);
    vi.stubGlobal("sessionStorage", session);
    vi.stubGlobal("document", {
      documentElement: racine,
      activeElement: null,
      get cookie() {
        return [...jarre].map(([k, v]) => `${k}=${v}`).join("; ");
      },
      set cookie(c: string) {
        efface.push(c);
        if (/max-age=0/i.test(c)) jarre.delete(c.split("=")[0]);
      },
      createElement: () => ({ remove: () => {} }),
      head: {
        append: (s: { src: string; onload: () => void; onerror: () => void }) => {
          scripts.push(s.src);
          queueMicrotask(() => {
            if (script === "bloqué") return s.onerror();
            f.Intercom = messenger;
            s.onload();
          });
        },
      },
    });
    const demandes: string[] = [];
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string) => {
        demandes.push(url);
        return Response.json({ espace: "essai123", jeton: `jeton-${demandes.length}` });
      }),
    );
    return { jarre, efface, appels, scripts, rappels, local, session, racine, demandes, quitter: () => partir.forEach((g) => g()), gestes: () => appels.map((a) => a[0]) };
  }
  const bouton = () => ({ isConnected: true, getClientRects: () => [{}], focus: vi.fn() }) as unknown as HTMLElement;

  beforeEach(() => vi.resetModules());
  const neuf = () => import("@/components/clone/support-en-ligne");

  it("au clic seulement : les traces d'un autre compte effacées, puis un démarrage par jeton, sans l'adresse ni l'identifiant en clair", async () => {
    const n = navigateur({ cookies: { "intercom-id-essai123": "a", "intercom-session-essai123": "b", autre: "c" } });
    const m = await neuf();
    expect(n.scripts).toEqual([]);
    expect(await m.ouvrirSupport(bouton())).toBe(true);
    expect(n.scripts).toEqual(["https://widget.intercom.io/widget/essai123"]);
    expect(n.demandes).toEqual(["/api/clone/support"]);
    expect([...n.jarre.keys()]).toEqual(["autre"]);
    expect(n.appels[0]).toEqual([
      "boot",
      { api_base: "https://api-iam.intercom.io", app_id: "essai123", intercom_user_jwt: "jeton-1", hide_default_launcher: true, theme_mode: "dark", language_override: "fr", session_duration: 3_600_000, page_title: "MEGGA" },
    ]);
    expect(n.gestes()).toEqual(["boot", "onShow", "onHide", "show"]);
  });

  const tour = () => new Promise((f) => setImmediate(f));

  it("rouvert : sans script de plus ni attente, et la session se vérifie ; le thème changé entre-temps le suit ; un jeton trop vieux est redemandé avant", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    const n = navigateur();
    const m = await neuf();
    await m.ouvrirSupport(bouton());
    n.rappels.onHide.forEach((f) => f());
    await m.ouvrirSupport(bouton());
    await tour();
    expect(n.appels.slice(4)).toEqual([["show"], ["update", { intercom_user_jwt: "jeton-2" }]]);
    n.rappels.onHide.forEach((f) => f());
    n.racine.dataset.themeClone = "clair";
    await m.ouvrirSupport(bouton());
    await tour();
    expect(n.appels.slice(6)).toEqual([["update", { theme_mode: "light" }], ["show"], ["update", { intercom_user_jwt: "jeton-3" }]]);
    n.rappels.onHide.forEach((f) => f());
    vi.setSystemTime(Date.now() + 46 * 60_000);
    await m.ouvrirSupport(bouton());
    expect(n.demandes).toHaveLength(4);
    expect(n.appels[9]).toEqual(["boot", expect.objectContaining({ intercom_user_jwt: "jeton-4" })]);
    expect(n.scripts).toHaveLength(1);
  });

  it("un second clic pendant l'ouverture attend la même : rien ne se ferme au bout de 8 secondes", async () => {
    vi.useFakeTimers();
    const n = navigateur({ script: "muet" });
    const m = await neuf();
    const premier = m.ouvrirSupport(bouton());
    await vi.advanceTimersByTimeAsync(2_000);
    const second = m.ouvrirSupport(bouton());
    await vi.advanceTimersByTimeAsync(1_000);
    n.rappels.onShow.forEach((f) => f());
    expect(await Promise.all([premier, second])).toEqual([true, true]);
    await vi.advanceTimersByTimeAsync(20_000);
    expect(n.demandes).toHaveLength(1);
    expect(n.gestes()).toEqual(["boot", "onShow", "onHide", "show"]);
  });

  it("un autre compte dans le même onglet : l'ancien est arrêté, même ouvert, dès son arrivée ou au clic, et le focus revient au bouton", async () => {
    const n = navigateur();
    const m = await neuf();
    const c = await import("@/components/clone/compte-onglet");
    c.retenirCompteOnglet("u1");
    await m.ouvrirSupport(bouton());
    m.oublierSupportDesAutres("u1");
    expect(n.gestes().at(-1)).toBe("show");
    c.retenirCompteOnglet("u2");
    const b = bouton();
    await m.ouvrirSupport(b);
    expect(n.gestes().slice(4, 6)).toEqual(["shutdown", "boot"]);
    expect(n.appels[5]).toEqual(["boot", expect.objectContaining({ intercom_user_jwt: "jeton-2" })]);
    n.rappels.onHide.slice(-1).forEach((f) => f());
    expect(b.focus).toHaveBeenCalledTimes(1);
    m.oublierSupportDesAutres("u3");
    expect(n.gestes().at(-1)).toBe("shutdown");
  });

  it("un départ pendant le chargement : rien ne démarre quand le script arrive, et l'e-mail ne s'ouvre pas", async () => {
    const n = navigateur();
    let lacher = () => {};
    vi.stubGlobal("fetch", () => new Promise((f) => (lacher = () => f(Response.json({ espace: "essai123", jeton: "j" })))));
    const m = await neuf();
    const p = m.ouvrirSupport(bouton());
    m.oublierSupport();
    expect(await p).toBe(true);
    lacher();
    await tour();
    expect(n.gestes()).not.toContain("boot");
  });

  it("le jeton renouvelé toutes les 45 minutes, par update", async () => {
    vi.useFakeTimers();
    const n = navigateur();
    const m = await neuf();
    await m.ouvrirSupport(bouton());
    await vi.advanceTimersByTimeAsync(45 * 60_000);
    expect(n.appels.at(-1)).toEqual(["update", { intercom_user_jwt: "jeton-2" }]);
    m.oublierSupport();
    await vi.advanceTimersByTimeAsync(90 * 60_000);
    expect(n.demandes).toHaveLength(2);
  });

  it("depuis l'espace d'une entreprise : sa route, son compte, le thème de la console ; l'accès retiré l'arrête, une panne non", async () => {
    vi.useFakeTimers();
    const n = navigateur();
    Object.assign(n.racine.dataset, { theme: "douce", themeClone: "clair" });
    const m = await neuf();
    const route = "/api/accueil/boulangerie/support";
    await m.ouvrirSupport(bouton(), { compte: "ana", route });
    expect(fetch).toHaveBeenLastCalledWith(route, expect.objectContaining({ method: "POST", headers: { "x-megga-compte": "ana" } }));
    expect(n.appels[0][1]).toMatchObject({ theme_mode: "dark", intercom_user_jwt: "jeton-1" });
    let statut = 503;
    vi.stubGlobal("fetch", vi.fn(async () => Response.json({}, { status: statut })));
    await vi.advanceTimersByTimeAsync(45 * 60_000);
    expect(n.gestes().at(-1)).toBe("show");
    statut = 404;
    await vi.advanceTimersByTimeAsync(45 * 60_000);
    expect(n.gestes().at(-1)).toBe("shutdown");
  });

  it("ouvert dans l'espace d'une entreprise, la page lui laisse sa place, et la reprend de toutes les façons ; jamais pour un clone", async () => {
    vi.useFakeTimers();
    const n = navigateur();
    const m = await neuf();
    const de = { compte: "ana", route: "/api/accueil/boulangerie/support" };
    const place = () => "supportEspace" in n.racine.dataset;
    expect(place()).toBe(false);
    await m.ouvrirSupport(bouton(), de);
    expect(place()).toBe(true);
    n.rappels.onHide.forEach((f) => f());
    expect(place()).toBe(false);
    await m.ouvrirSupport(bouton(), de);
    expect(place()).toBe(true);
    // la session expirée ou l'accès retiré, au renouvellement du jeton
    vi.stubGlobal("fetch", vi.fn(async () => Response.json({}, { status: 401 })));
    await vi.advanceTimersByTimeAsync(45 * 60_000);
    expect(place()).toBe(false);
    const c = navigateur();
    vi.resetModules();
    await (await neuf()).ouvrirSupport(bouton());
    expect("supportEspace" in c.racine.dataset).toBe(false);
  });

  it("script bloqué, hors ligne, ou rien au bout de 8 secondes : false, et rien ne s'ouvre plus tard", async () => {
    navigateur({ script: "bloqué" });
    expect(await (await neuf()).ouvrirSupport(bouton())).toBe(false);
    const hors = navigateur();
    vi.stubGlobal("navigator", { onLine: false });
    expect(await (await neuf()).ouvrirSupport(bouton())).toBe(false);
    expect(hors.demandes).toEqual([]);
    vi.useFakeTimers();
    vi.resetModules();
    const muet = navigateur({ script: "muet" });
    const p = (await neuf()).ouvrirSupport(bouton());
    await vi.advanceTimersByTimeAsync(7_999);
    expect(muet.gestes()).toEqual(["boot", "onShow", "onHide", "show"]);
    await vi.advanceTimersByTimeAsync(1);
    expect(await p).toBe(false);
    expect(muet.gestes().at(-1)).toBe("shutdown");
  });

  it("fermé : le focus revient au bouton, sauf s'il n'est plus là ou si la personne écrit ailleurs", async () => {
    const n = navigateur();
    const m = await neuf();
    const b = bouton();
    await m.ouvrirSupport(b);
    (document as unknown as { activeElement: unknown }).activeElement = { matches: () => true };
    n.rappels.onHide.forEach((f) => f());
    expect(b.focus).not.toHaveBeenCalled();
    (document as unknown as { activeElement: unknown }).activeElement = null;
    await m.ouvrirSupport(b);
    n.rappels.onHide.forEach((f) => f());
    expect(b.focus).toHaveBeenCalledTimes(1);
    const parti = { ...b, getClientRects: () => [] } as unknown as HTMLElement;
    await m.ouvrirSupport(parti);
    n.rappels.onHide.forEach((f) => f());
    expect(b.focus).toHaveBeenCalledTimes(1);
  });

  it("à toute sortie (oublierSaisie) : ses cookies et ses clés effacés, avec et sans domaine, même sans script", () => {
    const n = navigateur({ cookies: { "intercom-session-essai123": "b", "intercom-device-id-essai123": "c", autre: "d" } });
    oublierSaisie();
    expect([...n.jarre.keys()]).toEqual(["autre"]);
    for (const d of ["", "; domain=.megga.ai"]) expect(n.efface).toContain(`intercom-session-essai123=; path=/; max-age=0${d}`);
    expect(n.local.cles()).toEqual(["clone-theme"]);
    expect(n.session.cles()).toEqual(["clone-a-bientot"]);
    expect(n.gestes()).toEqual([]);
  });

  it("se déconnecter depuis l'espace de l'entreprise l'arrête aussi ; le message qu'il réécrit en s'arrêtant part avec la page", async () => {
    const n = navigateur();
    const m = await import("@/components/clone/support-en-ligne");
    const { sortir: partir } = await import("@/components/console/sortir");
    await m.ouvrirSupport(bouton());
    await partir();
    expect(n.gestes().at(-1)).toBe("shutdown");
    n.session.setItem("intercom.draft", "Bonjour");
    n.quitter();
    expect(n.session.cles()).toEqual(["clone-a-bientot"]);
  });
});
