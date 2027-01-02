import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, relative, resolve, sep } from "node:path";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { DROITS, type Droit } from "@/lib/admin/droits";
import { GARDE } from "@/lib/admin/garde";
import type { Base } from "@/lib/donnees/base";
import { baseEssai, compte, membre, roleVide } from "./aides";

// Toutes les routes de /api/admin passent par garde, gardeMembre ou gardeSession : la liste ci-dessous est celle de la carte des fichiers
// du plan ; une route sur le disque qui n'y est pas, une route qui n'est pas gardée ou gardée par un autre droit, fait échouer
// l'essai. Aucune Server Action (« use server ») sous l'admin : elle échapperait à la garde.

const CONSOLE = join(__dirname, "../..");
const API_ADMIN = join(CONSOLE, "src/app/api/admin");

type Methode = "GET" | "POST" | "PUT" | "PATCH" | "DELETE";
export const ROUTES: { fichier: string; methodes: Methode[]; droit: Droit | "membre" | "session"; params: Record<string, string>; client: boolean }[] = [
  { fichier: "equipe/membres/[id]/route.ts", methodes: ["PATCH", "DELETE"], droit: "equipe.gerer", params: { id: "limite" }, client: false },
  { fichier: "equipe/invitations/route.ts", methodes: ["POST"], droit: "equipe.gerer", params: {}, client: false },
  { fichier: "equipe/invitations/[id]/route.ts", methodes: ["POST", "DELETE"], droit: "equipe.gerer", params: { id: "in_x" }, client: false },
  { fichier: "equipe/roles/route.ts", methodes: ["POST"], droit: "equipe.gerer", params: {}, client: false },
  { fichier: "equipe/roles/[id]/route.ts", methodes: ["PATCH", "DELETE"], droit: "equipe.gerer", params: { id: "lecture" }, client: false },
  { fichier: "invitation/route.ts", methodes: ["POST"], droit: "session", params: {}, client: false },
  { fichier: "tarifs/route.ts", methodes: ["PUT"], droit: "tarifs.regler", params: {}, client: false },
  { fichier: "alertes/regles/route.ts", methodes: ["PUT"], droit: "alertes.regler", params: {}, client: false },
  { fichier: "propositions/route.ts", methodes: ["PUT"], droit: "clients.piloter", params: {}, client: false },
  { fichier: "sante/pause/route.ts", methodes: ["POST"], droit: "alertes.regler", params: {}, client: false },
  // Le droit de garde est clients.voir ; peutSaisirRecharge (alertes.regler ou tarifs.regler, périmètre complet) se vérifie dans la route.
  { fichier: "sante/soldes/google/recharges/route.ts", methodes: ["POST"], droit: "clients.voir", params: {}, client: false },
  { fichier: "depassement/route.ts", methodes: ["PUT"], droit: "tarifs.regler", params: {}, client: false },
  { fichier: "forfaits/route.ts", methodes: ["PUT"], droit: "tarifs.regler", params: {}, client: false },
  { fichier: "alertes/destinations/route.ts", methodes: ["POST"], droit: "alertes.regler", params: {}, client: false },
  { fichier: "alertes/destinations/[id]/route.ts", methodes: ["DELETE"], droit: "alertes.regler", params: { id: "slack" }, client: false },
  { fichier: "alertes/destinations/[id]/essai/route.ts", methodes: ["POST"], droit: "alertes.regler", params: { id: "slack" }, client: false },
  { fichier: "clients/[id]/valider/route.ts", methodes: ["POST"], droit: "versions.preparer", params: { id: "garage-essai" }, client: true },
  { fichier: "clients/[id]/versions/route.ts", methodes: ["POST"], droit: "versions.preparer", params: { id: "garage-essai" }, client: true },
  { fichier: "clients/[id]/versions/[numero]/essai/route.ts", methodes: ["POST"], droit: "versions.preparer", params: { id: "garage-essai", numero: "1" },
    client: true },
  { fichier: "clients/[id]/versions/[numero]/activer/route.ts", methodes: ["POST"], droit: "clients.piloter", params: { id: "garage-essai", numero: "1" },
    client: true },
  { fichier: "clients/[id]/reprise/route.ts", methodes: ["POST"], droit: "clients.piloter", params: { id: "garage-essai" }, client: true },
  { fichier: "clients/[id]/pays/route.ts", methodes: ["PUT"], droit: "clients.creer", params: { id: "garage-essai" }, client: true },
  { fichier: "clients/[id]/parrain/route.ts", methodes: ["PUT"], droit: "tarifs.regler", params: { id: "garage-essai" }, client: true },
  { fichier: "clients/[id]/fiche/route.ts", methodes: ["PATCH"], droit: "clients.creer", params: { id: "garage-essai" }, client: true },
  { fichier: "clients/[id]/logo/route.ts", methodes: ["PUT", "DELETE"], droit: "clients.creer", params: { id: "garage-essai" }, client: true },
  { fichier: "clients/[id]/logo/image/route.ts", methodes: ["GET"], droit: "clients.voir", params: { id: "garage-essai" }, client: true },
  { fichier: "clients/[id]/abonnement/route.ts", methodes: ["PUT", "DELETE"], droit: "tarifs.regler", params: { id: "garage-essai" }, client: true },
  { fichier: "clients/[id]/depassement/route.ts", methodes: ["PUT"], droit: "tarifs.regler", params: { id: "garage-essai" }, client: true },
  { fichier: "clients/[id]/demande-forfait/route.ts", methodes: ["DELETE"], droit: "tarifs.regler", params: { id: "garage-essai" }, client: true },
  { fichier: "clients/[id]/recharges/route.ts", methodes: ["POST"], droit: "tarifs.regler", params: { id: "garage-essai" }, client: true },
  { fichier: "clients/[id]/stripe/lien/route.ts", methodes: ["POST"], droit: "tarifs.regler", params: { id: "garage-essai" }, client: true },
  { fichier: "clients/[id]/stripe/portail/route.ts", methodes: ["POST"], droit: "tarifs.regler", params: { id: "garage-essai" }, client: true },
  { fichier: "clients/[id]/contrat/route.ts", methodes: ["PUT"], droit: "tarifs.regler", params: { id: "garage-essai" }, client: true },
  { fichier: "clients/[id]/stripe/facturer/route.ts", methodes: ["POST"], droit: "tarifs.regler", params: { id: "garage-essai" }, client: true },
  { fichier: "clients/[id]/stripe/prix/route.ts", methodes: ["POST"], droit: "tarifs.regler", params: { id: "garage-essai" }, client: true },
  { fichier: "clients/[id]/stripe/resilier/route.ts", methodes: ["POST"], droit: "tarifs.regler", params: { id: "garage-essai" }, client: true },
  { fichier: "clients/[id]/stripe/reprendre/route.ts", methodes: ["POST"], droit: "tarifs.regler", params: { id: "garage-essai" }, client: true },
  { fichier: "clients/[id]/factures/[facture]/payee/route.ts", methodes: ["POST"], droit: "tarifs.regler", params: { id: "garage-essai", facture: "in_essai" },
    client: true },
  { fichier: "clients/[id]/jetons/route.ts", methodes: ["POST", "DELETE"], droit: "acces.gerer", params: { id: "garage-essai" }, client: true },
  { fichier: "clients/[id]/cles/route.ts", methodes: ["POST"], droit: "acces.gerer", params: { id: "garage-essai" }, client: true },
  { fichier: "clients/[id]/cles/[cle]/route.ts", methodes: ["DELETE"], droit: "acces.gerer", params: { id: "garage-essai", cle: "d15a76f57ee4" },
    client: true },
  { fichier: "clients/[id]/applications/[outil]/lien/route.ts", methodes: ["POST"], droit: "acces.gerer", params: { id: "garage-essai", outil: "agenda" },
    client: true },
  { fichier: "clients/route.ts", methodes: ["POST"], droit: "clients.creer", params: {}, client: false },
  { fichier: "clients/[id]/installation/route.ts", methodes: ["PUT", "DELETE"], droit: "installations.gerer", params: { id: "garage-essai" }, client: true },
  { fichier: "clients/[id]/installation/image/route.ts", methodes: ["POST"], droit: "installations.gerer", params: { id: "garage-essai" }, client: true },
  { fichier: "comptes/[id]/suspension/route.ts", methodes: ["POST", "DELETE"], droit: "comptes.gerer", params: { id: "inconnu" }, client: false },
  { fichier: "comptes/[id]/sessions/route.ts", methodes: ["DELETE"], droit: "comptes.gerer", params: { id: "inconnu" }, client: false },
  { fichier: "comptes/[id]/double-authentification/route.ts", methodes: ["DELETE"], droit: "comptes.gerer", params: { id: "inconnu" }, client: false },
  { fichier: "comptes/sans-clone/route.ts", methodes: ["POST"], droit: "comptes.gerer", params: {}, client: false },
  { fichier: "clones/[id]/couper/route.ts", methodes: ["POST"], droit: "clones.gerer", params: { id: "t_inconnu" }, client: false },
  { fichier: "clones/[id]/relancer/route.ts", methodes: ["POST"], droit: "clones.gerer", params: { id: "t_inconnu" }, client: false },
  { fichier: "clones/[id]/supprimer/route.ts", methodes: ["POST"], droit: "comptes.gerer", params: { id: "t_inconnu" }, client: false },
  // L'argent d'un titulaire (lot 3 de l'audit, 3.6) : à tarifs.regler, et clones.voir vérifié dans la route.
  { fichier: "clones/[id]/credits/route.ts", methodes: ["POST"], droit: "tarifs.regler", params: { id: "t_inconnu" }, client: false },
  { fichier: "clones/[id]/rembourser/route.ts", methodes: ["POST"], droit: "tarifs.regler", params: { id: "t_inconnu" }, client: false },
  { fichier: "clones/[id]/remboursements/[demande]/route.ts", methodes: ["POST"], droit: "tarifs.regler", params: { id: "t_inconnu", demande: "demande-inconnue-0001" }, client: false },
  { fichier: "clones/[id]/portail/route.ts", methodes: ["POST"], droit: "tarifs.regler", params: { id: "t_inconnu" }, client: false },
  { fichier: "clones/parrainage/refuser/route.ts", methodes: ["POST"], droit: "clones.gerer", params: {}, client: false },
  { fichier: "clones/parrainage/code/route.ts", methodes: ["POST"], droit: "clones.gerer", params: {}, client: false },
  { fichier: "parrainage/route.ts", methodes: ["PUT"], droit: "tarifs.regler", params: {}, client: false },
  { fichier: "clients/[id]/parrainage/refuser/route.ts", methodes: ["POST"], droit: "tarifs.regler", params: { id: "garage-essai" }, client: true },
  { fichier: "clients/[id]/parrainage/code/route.ts", methodes: ["POST", "PUT"], droit: "tarifs.regler", params: { id: "garage-essai" }, client: true },
  { fichier: "clones/chercher/route.ts", methodes: ["POST"], droit: "clones.voir", params: {}, client: false },
  { fichier: "clones/liste/route.ts", methodes: ["POST"], droit: "clones.voir", params: {}, client: false },
  // La fermeture des comptes effacés (E9), toujours à vide : au droit de la suppression.
  { fichier: "clones/effaces/route.ts", methodes: ["GET"], droit: "comptes.gerer", params: {}, client: false },
  { fichier: "compte/route.ts", methodes: ["PATCH"], droit: "membre", params: {}, client: false },
  { fichier: "compte/photo/route.ts", methodes: ["PUT", "DELETE"], droit: "membre", params: {}, client: false },
  { fichier: "compte/mot-de-passe/route.ts", methodes: ["POST"], droit: "membre", params: {}, client: false },
  { fichier: "compte/sessions/route.ts", methodes: ["DELETE"], droit: "membre", params: {}, client: false },
  { fichier: "compte/preuve/route.ts", methodes: ["GET", "POST"], droit: "membre", params: {}, client: false },
  { fichier: "compte/courriel/route.ts", methodes: ["POST"], droit: "membre", params: {}, client: false },
  // La recherche (⌘K) : ouverte à tout membre, chaque groupe borné à ses droits (lib/admin/recherche.ts, essayée à part).
  { fichier: "recherche/route.ts", methodes: ["POST"], droit: "membre", params: {}, client: false },
];

/** Les fichiers d'un dossier, à toute profondeur, qui passent le filtre ; chemins relatifs (séparés par /) triés. Dossier absent : erreur. */
function fichiersDe(dossier: string, garder: (nom: string, chemin: string) => boolean): string[] {
  const racine = resolve(dossier);
  const parcourir = (d: string): string[] =>
    readdirSync(d).flatMap((n) => {
      const c = join(d, n);
      return statSync(c).isDirectory() ? parcourir(c) : garder(n, c) ? [relative(racine, c).split(sep).join("/")] : [];
    });
  return parcourir(racine).sort();
}

/** Les route.ts, .tsx, .js et .mjs d'un dossier (un dossier absent est une erreur). */
export function routesSurDisque(dossier: string): string[] {
  return fichiersDe(dossier, (n) => /^route\.(ts|tsx|js|mjs)$/.test(n));
}

/** Les fichiers qui portent la directive « use server » (seule sur sa ligne, en tête de module ou de fonction). */
function fichiersAvecUseServer(dossier: string): string[] {
  return fichiersDe(dossier, (_, c) => /^\s*["']use server["']/m.test(readFileSync(c, "utf8")));
}

/** Un rôle qui a les quinze droits sauf un ; rend son identifiant. */
async function roleSauf(db: Base, droit: Droit): Promise<string> {
  const id = `sauf-${droit}`;
  await db.ecrire("INSERT INTO admin_role (id, nom, description, droits, systeme, cree_le, modifie_le) VALUES (?, ?, '', ?, 0, '', '')",
    id, id, JSON.stringify(DROITS.filter((d) => d !== droit)));
  return id;
}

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

// L'atelier simulé : chaque fonction note son appel ; une route refusée n'en appelle aucune.
const appelsAtelier = vi.hoisted(() => [] as string[]);
vi.mock("@/lib/admin/atelier", async (original) => {
  const vrai = await original<typeof import("@/lib/admin/atelier")>();
  const atelier = Object.fromEntries(Object.keys(vrai.atelier).map((f) => [f, async () => {
    appelsAtelier.push(f);
    return {};
  }]));
  return { ...vrai, atelier, atelierBranche: () => true };
});

beforeEach(async () => {
  appelsAtelier.length = 0;
  etat.db = await baseEssai();
  await compte(etat.db, { id: "inconnu", courriel: "inconnu@megga.test" });
  (await membre(etat.db, { utilisateur: "vide", role: (await roleVide(etat.db)) }));
  await membre(etat.db, { utilisateur: "limite", role: "administration", perimetre: ["garage-essai"] });
});

type Gestionnaire = ((r: Request, ctx: { params: Promise<Record<string, string>> }) => Promise<Response>) & { [GARDE]?: true };

function appeler(f: Gestionnaire, fichier: string, methode: Methode, params: Record<string, string>, qui: string | null) {
  const chemin = dirname(fichier).replace(/\[(\w+)\]/g, (_, p: string) => params[p] ?? p);
  const headers: Record<string, string> = { origin: "http://localhost" };
  if (qui) headers["x-essai-qui"] = qui;
  const requete = new Request(`http://localhost/api/admin/${chemin}`, { method: methode, headers, body: methode === "GET" ? undefined : "{}" });
  return f(requete, { params: Promise.resolve(params) });
}

describe("les routes de /api/admin", () => {
  it("sont toutes dans la liste", async () => {
    // Avant la première route, le dossier n'existe pas encore : la liste doit alors être vide.
    const surDisque = existsSync(API_ADMIN) ? routesSurDisque(API_ADMIN) : [];
    expect(surDisque).toEqual(ROUTES.map((r) => r.fichier).sort());
  });

  it("se trouvent sur le disque, à toute profondeur, en .ts, .tsx, .js ou .mjs, sans les pages ; un dossier absent est une erreur", async () => {
    const d = mkdtempSync(join(tmpdir(), "routes-admin-"));
    try {
      const fichiers = { "a/route.ts": "", "b/c/route.ts": "", "b/page.tsx": "", "d/route.js": "", "e/route.tsx": "", "f/route.mjs": "",
        "g/route.test.ts": "", "h/routes.ts": "", "i/actions.ts": '"use server";\nexport async function f() {}',
        "j/page.tsx": "export default function P() {\n  async function agir() {\n    'use server';\n  }\n}", "k/notes.ts": "// ici, pas de 'use server'" };
      for (const [f, contenu] of Object.entries(fichiers)) {
        mkdirSync(dirname(join(d, f)), { recursive: true });
        writeFileSync(join(d, f), contenu);
      }
      expect(routesSurDisque(d)).toEqual(["a/route.ts", "b/c/route.ts", "d/route.js", "e/route.tsx", "f/route.mjs"]);
      expect(() => routesSurDisque(join(d, "absent"))).toThrow();
      expect(fichiersAvecUseServer(d)).toEqual(["i/actions.ts", "j/page.tsx"]);
    } finally {
      rmSync(d, { recursive: true, force: true });
    }
  });

  it("n'ont pas d'écriture hors des routes : aucun « use server » sous l'admin", async () => {
    for (const d of ["src/app/admin", "src/components/admin", "src/app/api/admin"]) {
      const dossier = join(CONSOLE, d);
      if (!existsSync(dossier)) continue; // pas encore écrit : rien à craindre
      expect(fichiersAvecUseServer(dossier), d).toEqual([]);
    }
  });

  for (const r of ROUTES) {
    it(`${r.fichier} : gardée, 401 sans session, 404 sans être membre, 403 sans son droit, 404 hors périmètre`, async () => {
      const route = (await import(/* @vite-ignore */ join(API_ADMIN, r.fichier))) as Record<string, unknown>;
      if (r.droit !== "session" && r.droit !== "membre") await membre(etat.db, { utilisateur: "presque", role: await roleSauf(etat.db, r.droit) });
      const exportees = Object.keys(route).filter((k) => ["GET", "HEAD", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"].includes(k));
      expect(exportees.sort()).toEqual([...r.methodes].sort());
      for (const m of r.methodes) {
        const f = route[m] as Gestionnaire;
        expect(f[GARDE], `${m} gardée`).toBe(true);
        expect((await appeler(f, r.fichier, m, r.params, null)).status, `${m} sans session`).toBe(401);
        if (r.droit === "session") continue;
        expect((await appeler(f, r.fichier, m, r.params, "inconnu")).status, `${m} sans être membre`).toBe(404);
        if (r.droit === "membre") continue; // ses propres gestes : aucun droit exigé (gardeMembre)
        expect((await appeler(f, r.fichier, m, r.params, "vide")).status, `${m} sans aucun droit`).toBe(403);
        expect((await appeler(f, r.fichier, m, r.params, "presque")).status, `${m} avec tous les droits sauf ${r.droit}`).toBe(403);
        if (r.client) {
          const dehors = { ...r.params, id: "boulangerie-essai" };
          expect((await appeler(f, r.fichier, m, dehors, "limite")).status, `${m} hors périmètre`).toBe(404);
        }
        expect(appelsAtelier, `${m} : aucun appel à l'atelier sur un refus`).toEqual([]);
      }
    });
  }
});
