import { isValidElement, type ReactElement, type ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { ClesLogiciels, ComptesClient, CreerCle, Jetons } from "@/app/admin/(espace)/clients/[id]/acces/acces";
import PageAcces from "@/app/admin/(espace)/clients/[id]/acces/page";
import { ChoixPays } from "@/app/admin/(espace)/clients/[id]/pays";
import { RefusChamps } from "@/lib/admin/atelier";
import { creerRole } from "@/lib/admin/roles";
import { TA } from "@/lib/admin/textes";
import type { Base } from "@/lib/donnees/base";
import { acces, baseEssai, membre } from "./aides";

// L'onglet Accès (lot D5), appelé comme Next.js le rend (session, base et atelier simulés) : ses comptes (les externes de son
// périmètre), ses jetons et ses clés, son pays ; chaque bloc suit son droit, un externe n'y entre pas, et rien ne part au
// navigateur que ce que l'écran montre.

const etat = vi.hoisted(() => ({ db: undefined as unknown as Base, qui: null as string | null }));
vi.mock("next/server", async (original) => ({ ...(await original<typeof import("next/server")>()), connection: async () => {} }));
vi.mock("@/lib/base", async (original) => ({
  ...(await original<typeof import("@/lib/base")>()),
  pret: async () => etat.db,
  donnees: () => etat.db,
}));
vi.mock("@/lib/auth", async (original) => ({
  ...(await original<typeof import("@/lib/auth")>()),
  session: async () => (etat.qui ? { user: { id: etat.qui, email: `${etat.qui}@megga.test`, name: etat.qui } } : null),
}));
vi.mock("next/navigation", () => ({
  redirect: (url: string) => {
    throw new Error(`redirect:${url}`);
  },
  notFound: () => {
    throw new Error("404");
  },
  useRouter: () => ({ refresh: () => {} }),
}));

const simule = vi.hoisted(() => ({ appels: [] as string[], cles: {} as unknown, client: null as Error | null }));
vi.mock("@/lib/admin/atelier", async (original) => {
  const vrai = await original<typeof import("@/lib/admin/atelier")>();
  return {
    ...vrai,
    atelier: {
      ...vrai.atelier,
      client: async (id: string) => {
        simule.appels.push(`client ${id}`);
        if (simule.client) throw simule.client;
        return { id, nom_agent: "Max", entreprise: "Garage", version_en_service: 1, derniere_version: 1, gere_par_megga: true, config: {}, pays: "CH" };
      },
      cles: async (id: string) => {
        simule.appels.push(`cles ${id}`);
        if (simule.cles instanceof Error) throw simule.cles;
        return simule.cles;
      },
    },
  };
});

const page = (id = "garage-essai") => PageAcces({ params: Promise.resolve({ id }) } as never);
const enHtml = (t: string) => t.replaceAll("'", "&#x27;");

function elements(n: unknown, type: unknown): ReactElement<Record<string, unknown>>[] {
  if (Array.isArray(n)) return n.flatMap((x) => elements(x, type));
  if (!isValidElement(n)) return [];
  const el = n as ReactElement<Record<string, unknown>>;
  return [...(el.type === type ? [el] : []), ...Object.values(el.props).flatMap((v) => elements(v, type))];
}

beforeEach(async () => {
  etat.db = await baseEssai();
  simule.appels = [];
  simule.client = null;
  simule.cles = { client: "garage-essai", cles: [{ id: "d15a76f57ee4", logiciel: "caisse", par_minute: 30, cree: 1_800_000_000, retiree: null,
    empreinte: "ne-doit-pas-sortir" }] };
  const s = acces({ superadmin: true });
  const pilote = await creerRole(etat.db, s, { nom: "Pilote", droits: ["clients.voir", "clients.piloter"] });
  await membre(etat.db, { utilisateur: "chef", role: "superadmin" });
  await membre(etat.db, { utilisateur: "exploitant", role: "exploitation" });
  await membre(etat.db, { utilisateur: "pilote", role: pilote.id });
  await membre(etat.db, { utilisateur: "invite", role: "administration", externe: true, perimetre: ["garage-essai"] });
  await membre(etat.db, { utilisateur: "ailleurs", role: "administration", externe: true, perimetre: ["boulangerie-essai"] });
  await membre(etat.db, { utilisateur: "lecteur", role: "lecture" });
  await membre(etat.db, { utilisateur: "interne-garage", role: "lecture", perimetre: ["garage-essai"] });
  await membre(etat.db, { utilisateur: "exploitant-ailleurs", role: "exploitation", perimetre: ["boulangerie-essai"] });
  await etat.db.ecrire('UPDATE "user" SET "twoFactorEnabled" = ? WHERE id = ?', true, "invite");
  etat.qui = "exploitant";
});

describe("l'onglet Accès", () => {
  it("les comptes du client : ses externes seuls (pas un membre de l'équipe limité à lui), leur e-mail et leur double authentification, sans les gestes réservés au superadmin", async () => {
    const arbre = await page();
    const comptes = elements(arbre, ComptesClient)[0].props;
    expect(comptes.gerer).toBe(true);
    expect(comptes.comptes).toEqual([{ id: "invite", nom: "INVITE", image: null, sous: TA.compteEtat("invite@megga.test", TA.doubleParApplication),
      droite: TA.jamaisConnecte, suspendu: false, sessions: 0, deuxFacteurs: false, main: false }]);
    // un superadmin a la main sur le compte d'un externe (un membre) : suspendre, et retirer sa double authentification
    etat.qui = "chef";
    expect(elements(await page(), ComptesClient)[0].props.comptes).toMatchObject([{ id: "invite", deuxFacteurs: true, main: true }]);
  });

  it("les jetons, les clés des logiciels (rien de plus que ce que l'écran montre) et le pays", async () => {
    const arbre = await page();
    expect(elements(arbre, Jetons)[0].props).toEqual({ id: "garage-essai", nom: "Garage" });
    expect(elements(arbre, CreerCle)).toHaveLength(1);
    expect(elements(arbre, ClesLogiciels)[0].props).toEqual({ id: "garage-essai",
      cles: [{ id: "d15a76f57ee4", logiciel: "caisse", parMinute: 30, creeLe: TA.moment(1_800_000_000).slice(0, 10), retireeLe: null }] });
    expect(JSON.stringify(elements(arbre, ClesLogiciels)[0].props)).not.toContain("ne-doit-pas-sortir");
    expect(elements(arbre, ChoixPays)[0].props).toMatchObject({ id: "garage-essai", pays: "CH" });
    expect(renderToStaticMarkup(arbre as ReactNode)).toContain("Suisse");
  });

  it("hors Cloudflare ou jamais mis en service : la phrase 409 de l'atelier tient lieu de liste, sans « Créer une clé »", async () => {
    const phrase = "hors Cloudflare, les clés se créent chez le client : python -m noyau.cles creer <logiciel> (docs/api.md)";
    simule.cles = new RefusChamps(409, phrase);
    const arbre = await page();
    expect([elements(arbre, ClesLogiciels).length, elements(arbre, CreerCle).length]).toEqual([0, 0]);
    expect(renderToStaticMarkup(arbre as ReactNode)).toContain(enHtml(phrase).replace("<logiciel>", "&lt;logiciel&gt;"));
  });

  it("en lecture (comptes.voir) : les comptes sans geste ; ni jetons, ni clés, ni pays, et l'atelier ne lit pas les clés", async () => {
    etat.qui = "lecteur";
    const arbre = await page();
    expect(elements(arbre, ComptesClient)[0].props.gerer).toBe(false);
    expect([elements(arbre, Jetons).length, elements(arbre, ClesLogiciels).length, elements(arbre, ChoixPays).length]).toEqual([0, 0, 0]);
    expect(simule.appels).toEqual(["client garage-essai"]);
  });

  it("un externe, un membre qui ne fait que piloter (la main est en tête du dossier), ou hors du périmètre : 404, sans appel", async () => {
    for (const qui of ["invite", "pilote"]) {
      etat.qui = qui;
      await expect(page(), qui).rejects.toThrow("404");
    }
    // Un membre de l'équipe qui a les droits de l'onglet, mais pour un autre client que celui-ci.
    etat.qui = "exploitant-ailleurs";
    await expect(page()).rejects.toThrow("404");
    expect(simule.appels).toEqual([]);
    expect(elements(await page("boulangerie-essai"), ComptesClient)).toHaveLength(1);
  });

  it("l'atelier injoignable : sa phrase, et les comptes quand même ; ni jetons, ni clés, ni pays", async () => {
    simule.client = new RefusChamps(502, "L'atelier ne répond pas.");
    const arbre = await page();
    expect(renderToStaticMarkup(arbre as ReactNode)).toContain(enHtml("L'atelier ne répond pas."));
    expect(elements(arbre, ComptesClient)[0].props.comptes).toMatchObject([{ id: "invite" }]);
    expect([elements(arbre, Jetons).length, elements(arbre, ClesLogiciels).length, elements(arbre, CreerCle).length, elements(arbre, ChoixPays).length]).toEqual([0, 0, 0, 0]);
  });
});
