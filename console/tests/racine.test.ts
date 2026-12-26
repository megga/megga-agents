import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import Racine from "@/app/page";
import type { Base } from "@/lib/donnees/base";
import { baseEssai, compte, membre } from "./admin/aides";

// La racine n'a pas d'écran : elle envoie chacun chez lui. Sur l'adresse de l'équipe, l'admin tout de suite ; sur l'espace
// client, ou partout quand la console n'a qu'une adresse (en local), le tri complet.

type Session = { user: { id: string; email: string; name: string }; session: { codeAttendu?: boolean } };
const etat = vi.hoisted(() => ({ db: null as unknown, session: null as unknown, entetes: new Headers(), lectures: [] as string[] }));
vi.mock("next/server", async (original) => ({ ...(await original<typeof import("next/server")>()), connection: async () => {} }));
vi.mock("next/navigation", () => ({
  redirect: (url: string) => {
    throw new Error(`redirect:${url}`);
  },
}));
vi.mock("@/lib/hotes", async (original) => ({ ...(await original<typeof import("@/lib/hotes")>()), entetes: async () => etat.entetes }));
vi.mock("@/lib/base", async (original) => ({ ...(await original<typeof import("@/lib/base")>()), pret: async () => (etat.lectures.push("base"), etat.db) }));
vi.mock("@/lib/auth", async (original) => ({ ...(await original<typeof import("@/lib/auth")>()), session: async () => (etat.lectures.push("session"), etat.session) }));

const CONSOLE = "console.megga.test";
const APP = "app.megga.test";
let db: Base;

const session = (id: string, codeAttendu = false): Session => ({ user: { id, email: `${id}@exemple.test`, name: id }, session: { codeAttendu } });
/** Où la racine envoie la session en cours, sur l'hôte de la requête. */
async function arrivee(hote: string, s: Session | null): Promise<string> {
  etat.entetes = new Headers({ "x-forwarded-host": hote, host: "container" });
  etat.session = s;
  return Racine().then(
    () => "un écran",
    (e: Error) => e.message.replace(/^redirect:/, ""),
  );
}

beforeEach(async () => {
  vi.stubEnv("BETTER_AUTH_URL", `https://${CONSOLE}`);
  vi.stubEnv("APP_URL", `https://${APP}`);
  // L'espace d'une entreprise n'existe qu'avec l'atelier branché.
  vi.stubEnv("ATELIER_URL", "http://atelier.test");
  vi.stubEnv("ATELIER_JETON", "jeton-megga");
  etat.db = db = await baseEssai();
  etat.lectures = [];
  // Un compte ordinaire, le titulaire d'un clone, un compte né d'un fournisseur et pas fini, le client d'une entreprise.
  for (const id of ["ordinaire", "titulaire", "attente"]) await compte(db, { id, courriel: `${id}@exemple.test` });
  await db.ecrire("INSERT INTO clone_compte (utilisateur, titulaire, zone, cree_le) VALUES ('titulaire', 't_essai', 'europe', 'x')");
  await db.ecrire(
    'INSERT INTO account (id, "accountId", "providerId", "userId", "createdAt", "updatedAt") VALUES (?, ?, ?, ?, ?, ?)',
    "a1", "g1", "google", "attente", "2026-11-18T10:00:00.000Z", "2026-11-18T10:00:00.000Z",
  );
  await db.ecrire("UPDATE admin_role SET droits = ? WHERE id = 'administration'", JSON.stringify(["clients.voir", "versions.preparer"]));
  await membre(db, { utilisateur: "fleuriste", role: "administration", externe: true, perimetre: ["fleuriste-geneve"] });
  await membre(db, { utilisateur: "chef", role: "superadmin" });
});
afterEach(() => vi.unstubAllEnvs());

/** Le tri : chaque compte, et le chemin où il arrive ; à l'admin, ou sur l'espace client. */
const TRI: { nom: string; s: Session | null; vers: string; chez: "ici" | "app" | "console" }[] = [
  { nom: "sans session", s: null, vers: "/connexion", chez: "ici" },
  { nom: "un membre qui doit encore le code reçu par e-mail", s: session("chef", true), vers: "/admin/connexion/code-mail", chez: "console" },
  { nom: "le titulaire d'un clone", s: session("titulaire"), vers: "/clone", chez: "app" },
  { nom: "une inscription à finir", s: session("attente"), vers: "/clone/inscription", chez: "app" },
  { nom: "le client d'une seule entreprise", s: session("fleuriste"), vers: "/accueil/fleuriste-geneve", chez: "app" },
  { nom: "un membre de l'équipe", s: session("chef"), vers: "/admin", chez: "console" },
  { nom: "un compte ordinaire", s: session("ordinaire"), vers: "/admin", chez: "console" },
];

describe("la racine", () => {
  it("sur l'adresse de l'équipe : l'admin, sans lire ni la session ni la base", async () => {
    for (const { nom, s } of TRI) expect(await arrivee(CONSOLE, s), nom).toBe("/admin");
    expect(etat.lectures).toEqual([]);
  });

  it.each(TRI)("sur l'espace client, $nom : $vers", async ({ s, vers, chez }) => {
    expect(await arrivee(APP, s)).toBe(chez === "console" ? `https://${CONSOLE}${vers}` : vers);
  });

  it.each(TRI)("avec une seule adresse, $nom : $vers", async ({ s, vers }) => {
    vi.stubEnv("APP_URL", "");
    expect(await arrivee(CONSOLE, s)).toBe(vers);
  });

  it("un compte marqué (adresse à prouver) va d'abord au code reçu par e-mail, même si sa session ne l'attend pas", async () => {
    for (const id of ["chef", "titulaire"]) {
      await db.ecrire("INSERT INTO admin_adresse_a_prouver (utilisateur, depuis) VALUES (?, ?)", id, "2026-12-26T10:00:00.000Z");
      expect(await arrivee(APP, session(id)), id).toBe(`https://${CONSOLE}/admin/connexion/code-mail`);
      vi.stubEnv("APP_URL", "");
      expect(await arrivee(CONSOLE, session(id)), id).toBe("/admin/connexion/code-mail");
      vi.stubEnv("APP_URL", `https://${APP}`);
    }
  });

  it("ne lit pas la base sans session, ni avant le code reçu par e-mail", async () => {
    await arrivee(APP, null);
    await arrivee(APP, session("chef", true));
    expect(etat.lectures).toEqual(["session", "session"]);
  });
});
