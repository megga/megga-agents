import { cloneElement, isValidElement, type ReactElement, type ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import PageSante from "@/app/admin/(espace)/sante/page";
import type { Releves } from "@/lib/admin/releves";
import type { AlertesEnvoyees } from "@/lib/admin/atelier";
import { TV } from "@/lib/admin/textes-vue";
import type { Base } from "@/lib/donnees/base";
import { baseEssai, membre } from "./aides";

// La page Santé avec le bloc Soldes, rendue comme Next.js la rend (session, base, atelier et porte simulés) : le bloc sous la
// phrase, seulement à un périmètre complet ; un fournisseur bas, vide ou indisponible compte dans la phrase ; le « + » de la
// recharge n'est pas pour le rôle Lecture ; une source muette ne fait pas tomber la page.

const etat = vi.hoisted(() => ({
  db: undefined as unknown as Base,
  qui: null as string | null,
  atelier: {} as { fournisseurs?: unknown } | null,
  porte: {} as unknown,
}));
vi.mock("server-only", () => ({}));
vi.mock("next/server", async (original) => ({ ...(await original<typeof import("next/server")>()), connection: async () => {}, after: () => {} }));
vi.mock("@/lib/base", async (original) => ({ ...(await original<typeof import("@/lib/base")>()), pret: async () => etat.db, donnees: () => etat.db }));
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
  usePathname: () => "/admin/sante",
}));
vi.mock("next/link", async () => {
  const { createElement } = await import("react");
  return { useLinkStatus: () => ({ pending: false }), default: (p: { href: string; className?: string; children?: ReactNode }) => createElement("a", { href: p.href, className: p.className }, p.children) };
});

const RELEVE: Releves = { depuis: "2026-12-13", periode_jours: 1, devise: "USD", clients: [] };
const ALERTES: AlertesEnvoyees = { mesures: {}, fenetre_max: 30, proposees: false, regles: [], destinations: [], etats: [] };
vi.mock("@/lib/admin/atelier", async (original) => {
  const vrai = await original<typeof import("@/lib/admin/atelier")>();
  return {
    ...vrai,
    atelierBranche: () => true,
    atelier: {
      ...vrai.atelier,
      releves: async () => RELEVE,
      clients: async () => ({ clients: [], porte: true }),
      alertesEnvoyees: async () => ALERTES,
      soldes: async () => {
        if (etat.atelier === null) throw new vrai.RefusChamps(504, "muet");
        return etat.atelier;
      },
    },
  };
});

/** Les composants async du serveur se rendent d'abord ; le reste se dessine en HTML. */
async function resoudre(n: unknown): Promise<unknown> {
  if (Array.isArray(n)) return Promise.all(n.map(resoudre));
  if (!isValidElement(n)) return n;
  const el = n as ReactElement<{ children?: unknown }>;
  if (typeof el.type === "function" && el.type.constructor.name === "AsyncFunction") return resoudre(await (el.type as (p: unknown) => Promise<unknown>)(el.props));
  return el.props.children === undefined ? el : cloneElement(el, { children: await resoudre(el.props.children) } as never);
}
const page = async () => renderToStaticMarkup((await resoudre(await PageSante())) as ReactNode);

const ATELIER_BON = {
  fournisseurs: [
    { id: "telnyx", unite: "USD", restant: 84.2, reference: 100, remise_a_zero: null, releve_le: "2026-12-13T08:00:00Z" },
    { id: "elevenlabs", unite: "caracteres", restant: 21_840_000, reference: 33_000_000, remise_a_zero: "2027-01-04", releve_le: "2026-12-13T08:00:00Z" },
  ],
};
const GOOGLE = { id: "google", unite: "USD", restant: 37.1, reference: 50, estime: true, releve_le: "2026-12-13T08:00:00Z", recharges: 1 };

beforeEach(async () => {
  etat.db = await baseEssai();
  etat.atelier = ATELIER_BON;
  etat.porte = GOOGLE;
  vi.stubEnv("CLONE_URL", "http://porte.test");
  vi.stubEnv("CLONE_ADMIN_JETON", "jeton-porte");
  vi.stubGlobal("fetch", vi.fn(async (url: string) => (url.includes("/soldes/google") ? (etat.porte === null ? new Response(null, { status: 503 }) : Response.json(etat.porte)) : new Response(null, { status: 404 }))));
  await membre(etat.db, { utilisateur: "exploitation", role: "exploitation" });
  await membre(etat.db, { utilisateur: "finance", role: "finance" });
  await membre(etat.db, { utilisateur: "lecture", role: "lecture" });
  await membre(etat.db, { utilisateur: "limite", role: "exploitation", perimetre: ["garage-essai"] });
  etat.qui = "exploitation";
});
afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

describe("le bloc Soldes de Santé", () => {
  it("pose les trois anneaux sous la phrase et avant les briques, chacun avec son nom accessible et sa valeur", async () => {
    const h = await page();
    expect(h).toContain(TV.soldes.titre);
    expect(h).toContain('aria-label="Telnyx 84,20 USD"');
    expect(h).toContain(`aria-label="ElevenLabs 21,8 M caractères"`);
    expect(h).toContain('aria-label="Google 37,10 USD"');
    expect(h).toContain("Remise à zéro le 4 janv.");
    expect(h).toContain(TV.soldes.estime);
    expect(h.indexOf("sl-phrase")).toBeLessThan(h.indexOf("kw-bloc"));
    expect(h.indexOf("kw-bloc")).toBeLessThan(h.indexOf("sl-l"));
    // Tout va bien : aucun mot d'état, et la phrase le dit.
    expect(h).not.toContain(TV.soldes.etats.bas);
    expect(h).not.toContain(TV.soldes.etats.indisponible);
    expect(h).toContain(TV.pointsARegarder(0));
  });

  it("n'emploie que les textes de la toile : aucun autre mot dans le bloc", async () => {
    const h = await page();
    const bloc = h.slice(h.indexOf("kw-bloc"), h.indexOf("</section>", h.indexOf("kw-bloc")));
    const textes = [...bloc.matchAll(/>([^<>]+)</g)].map((m) => m[1]).filter((t) => t.trim());
    expect(new Set(textes)).toEqual(new Set([TV.soldes.titre, "84,20", "USD", "21,8 M", "caractères", "37,10", "Telnyx", "ElevenLabs", "Google", TV.soldes.remiseAZero("4 janv."), TV.soldes.estime]));
  });

  it("un fournisseur bas, vide ou indisponible compte dans la phrase et dit son mot", async () => {
    etat.atelier = { fournisseurs: [{ ...ATELIER_BON.fournisseurs[0], restant: 6.4 }, { ...ATELIER_BON.fournisseurs[1], restant: 0 }] };
    etat.porte = { ...GOOGLE, restant: 0 };
    const h = await page();
    expect(h).toContain(TV.pointsARegarder(3));
    expect(h).toContain(TV.soldes.etats.bas);
    expect(h.match(new RegExp(`>${TV.soldes.etats.vide}<`, "g"))).toHaveLength(2);
    expect(h).toContain("--kw-c:var(--etat-panne)");
    expect(h).toContain("kw-piste kw-vide");
  });

  it("une source muette ne fait pas tomber la page : ses fournisseurs sont Indisponibles et comptés", async () => {
    etat.atelier = null;
    const h = await page();
    expect(h.match(new RegExp(`>${TV.soldes.etats.indisponible}<`, "g"))).toHaveLength(2);
    expect(h).toContain('aria-label="Telnyx"');
    expect(h).toContain('aria-label="Google 37,10 USD"');
    expect(h).toContain(TV.pointsARegarder(2));
    etat.porte = null;
    const t = await page();
    expect(t.match(new RegExp(`>${TV.soldes.etats.indisponible}<`, "g"))).toHaveLength(3);
    expect(t).toContain(TV.pointsARegarder(3));
  });

  it("Google sans recharge saisie : l'anneau vide et le « + » seul, ni mot d'état ni « Estimé », hors de la phrase", async () => {
    etat.porte = { id: "google", unite: "USD", restant: null, reference: null, estime: true, releve_le: "2026-12-13T08:00:00Z", recharges: 0 };
    const h = await page();
    expect(h).toContain('aria-label="Google"');
    expect(h).toContain(`aria-label="${TV.soldes.saisirRecharge}"`);
    expect(h).not.toContain(TV.soldes.etats.indisponible);
    expect(h).not.toContain(TV.soldes.estime);
    expect(h).toContain(TV.pointsARegarder(0));
  });

  it("le « + » de la recharge : pour Exploitation et Finance, pas pour Lecture", async () => {
    for (const qui of ["exploitation", "finance"]) {
      etat.qui = qui;
      expect(await page(), qui).toContain(`aria-label="${TV.soldes.saisirRecharge}"`);
    }
    etat.qui = "lecture";
    const h = await page();
    expect(h).toContain("kw-bloc");
    expect(h).not.toContain(TV.soldes.saisirRecharge);
  });

  it("n'est pas montré à un périmètre limité, et rien n'est lu pour lui", async () => {
    etat.qui = "limite";
    const h = await page();
    expect(h).not.toContain("kw-bloc");
    expect(h).not.toContain(TV.soldes.titre);
    const f = vi.mocked(fetch);
    expect(f.mock.calls.filter(([u]) => String(u).includes("/soldes/google"))).toEqual([]);
  });
});
