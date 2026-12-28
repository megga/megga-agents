import { readFileSync } from "node:fs";
import { join } from "node:path";
import { renderToStaticMarkup } from "react-dom/server";
import { createElement } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { GET as securityTxt } from "@/app/.well-known/security.txt/route";
import { EcranAide } from "@/app/clone/(logiciel)/aide/ecran";
import { Message } from "@/app/connexion/connexion";
import { messageErreur } from "@/app/connexion/erreurs";
import { FormulaireClone } from "@/app/clone/inscription/formulaire";
import { R_VAL } from "@/components/clone/styles";
import { accordsDe, noterAccords, retirerAccord, VERSIONS } from "@/lib/accords";
import { effacerCompte } from "@/lib/clone";
import type { Base } from "@/lib/donnees/base";
import { LIENS_LEGAUX } from "@/lib/liens-legaux";
import { T } from "@/lib/textes";
import { TC } from "@/lib/textes-clone";
import { baseEssai } from "./admin/aides";

// Le lot 1 de l'audit (légal et contact). Les textes légaux vivent sur le site, megga.ai, jamais dans le logiciel (décision
// de Julien du 01.12.2026) : le logiciel n'y renvoie que par des liens. Les accords donnés sont gardés avec la version du
// texte et l'heure ; le contact est support@megga.ai (Q5), jamais une adresse inventée.

vi.mock("next/server", async (original) => ({ ...(await original<typeof import("next/server")>()), connection: async () => {} }));
vi.mock("next/navigation", () => ({
  useRouter: () => ({ replace: () => {}, refresh: () => {}, push: () => {} }),
  usePathname: () => "/clone/inscription/accords",
  useSearchParams: () => new URLSearchParams(),
}));

const etat = vi.hoisted(() => ({ db: undefined as unknown as Base }));

beforeEach(async () => {
  etat.db = await baseEssai();
});
afterEach(() => {
  vi.unstubAllEnvs();
});

const accords = async (u: string) => (await accordsDe(etat.db, u)).map(({ accord, version, retire_le }) => ({ accord, version, retire: retire_le !== null }));

describe("les accords d'un compte", () => {
  it("noter : le texte, sa version en vigueur, l'heure ; redonné, il repart à neuf", async () => {
    const t0 = new Date("2026-12-01T10:00:00.000Z");
    await noterAccords(etat.db, "u1", ["conditions", "confidentialite"], t0);
    expect(await accords("u1")).toEqual([
      { accord: "conditions", version: VERSIONS.conditions, retire: false },
      { accord: "confidentialite", version: VERSIONS.confidentialite, retire: false },
    ]);
    expect((await accordsDe(etat.db, "u1"))[0].donne_le).toBe(t0.toISOString());
    // Un autre compte n'y voit rien.
    expect(await accords("u2")).toEqual([]);
    // La boîte : donnée, retirée, redonnée.
    await noterAccords(etat.db, "u1", ["boite"], t0);
    await retirerAccord(etat.db, "u1", "boite", new Date("2026-12-02T10:00:00.000Z"));
    expect((await accords("u1")).find((a) => a.accord === "boite")).toEqual({ accord: "boite", version: VERSIONS.boite, retire: true });
    const t1 = new Date("2026-12-03T10:00:00.000Z");
    await noterAccords(etat.db, "u1", ["boite"], t1);
    const boite = (await accordsDe(etat.db, "u1")).find((a) => a.accord === "boite")!;
    expect([boite.donne_le, boite.retire_le]).toEqual([t1.toISOString(), null]);
  });

  it("retirer : seulement un accord donné et encore valable ; jamais une date de retrait réécrite", async () => {
    await retirerAccord(etat.db, "u1", "boite");
    expect(await accords("u1")).toEqual([]);
    await noterAccords(etat.db, "u1", ["boite"]);
    const premier = new Date("2026-12-02T10:00:00.000Z");
    await retirerAccord(etat.db, "u1", "boite", premier);
    await retirerAccord(etat.db, "u1", "boite", new Date("2026-12-05T10:00:00.000Z"));
    expect((await accordsDe(etat.db, "u1"))[0].retire_le).toBe(premier.toISOString());
  });

  it("effacés avec le compte", async () => {
    await noterAccords(etat.db, "u1", ["conditions", "confidentialite", "boite"]);
    await noterAccords(etat.db, "u2", ["conditions"]);
    await effacerCompte(etat.db, "u1");
    expect(await accords("u1")).toEqual([]);
    expect(await accords("u2")).toHaveLength(1);
  });

  it("chaque version est une date, celle du texte sur le site", () => {
    for (const v of Object.values(VERSIONS)) expect(v).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    const MOIS = ["janvier", "février", "mars", "avril", "mai", "juin", "juillet", "août", "septembre", "octobre", "novembre", "décembre"];
    const dateDe = (page: string) => {
      const m = /Dernière mise à jour\s*:\s*(\d{1,2})(?:er)? (\S+) (\d{4})/.exec(readFileSync(new URL(`../../site/public/${page}/index.html`, import.meta.url), "utf8"))!;
      return `${m[3]}-${String(MOIS.indexOf(m[2]) + 1).padStart(2, "0")}-${m[1].padStart(2, "0")}`;
    };
    expect({ conditions: VERSIONS.conditions, confidentialite: VERSIONS.confidentialite, boite: VERSIONS.boite }).toEqual({
      conditions: dateDe("conditions"),
      confidentialite: dateDe("confidentialite"),
      boite: dateDe("confidentialite"),
    });
  });
});

describe("les liens légaux mènent au site, jamais au logiciel", () => {
  it("le clone et le portail Stripe mènent aux mêmes textes", () => {
    const lire = (f: string) => readFileSync(join(__dirname, "../../clone", f), "utf8");
    expect(lire("wrangler.jsonc")).toMatch(/"SECURITE_POLITIQUE": "https:\/\/megga\.ai\/mentions-legales\/#4-signaler-une-faille"/);
    expect(lire("outils/catalogue-stripe.mjs")).toContain(`"business_profile[privacy_policy_url]": "${LIENS_LEGAUX.confidentialite}"`);
    expect(lire("outils/catalogue-stripe.mjs")).toContain(`"business_profile[terms_of_service_url]": "${LIENS_LEGAUX.conditions}"`);
  });

  it("megga.ai, en https, une page par texte", () => {
    expect(LIENS_LEGAUX).toEqual({ conditions: "https://megga.ai/conditions/", confidentialite: "https://megga.ai/confidentialite/" });
  });

  it("« Presque fini » : deux cases, chacune avec son lien, et le bouton éteint tant qu'elles ne sont pas cochées", () => {
    const html = renderToStaticMarkup(
      createElement(FormulaireClone, { pays: [{ code: "FR", nom: "France" }], compte: { utilisateur: "u1", courriel: "ondine@exemple.fr", fournisseur: "google", prenom: "Ondine", garantie: true } }),
    );
    for (const href of Object.values(LIENS_LEGAUX)) expect(html).toContain(`href="${href}" target="_blank" rel="noopener noreferrer"`);
    expect(html).toContain(TC.accordConditions.lien.replaceAll("'", "&#x27;"));
    expect(html).toContain(TC.accordConfidentialite.lien);
    expect((html.match(/type="checkbox"/g) ?? []).length).toBe(2);
    // L'âge, dit dans la case des conditions ; jamais une date de naissance.
    expect(html).toContain("J&#x27;ai 18 ans ou plus et j&#x27;accepte les ");
    expect(html).not.toMatch(/naissance|type="date"|traitement de mes données|Union européenne/);
    // Éteint, et non désactivé (toile) : atteignable au clavier, il ne fait rien tant que le pays et les deux cases manquent.
    expect(html).toMatch(/<button[^>]*type="submit"[^>]*aria-disabled="true"/);
    expect(html).not.toMatch(/<button[^>]*type="submit"[^>]*\sdisabled=""/);
  });

  it("Réglages › Aide : « Conditions d’utilisation » et « Politique de confidentialité », « Lire » dans un nouvel onglet", () => {
    const html = renderToStaticMarkup(createElement(EcranAide, { identifiant: "MG-7Q4K-2PXD", contact: "support@megga.ai" }));
    expect(html).toContain('href="mailto:support@megga.ai"');
    for (const href of Object.values(LIENS_LEGAUX)) expect(html).toContain(`href="${href}" target="_blank" rel="noopener noreferrer"`);
    // Les textes de la toile, au signe près : l'apostrophe courbe, l'identifiant dans la police du logiciel, le signe de sortie.
    expect(html).toContain("Conditions d’utilisation");
    expect(html).toContain(TC.politiqueConfidentialite);
    expect(html).toContain(`<span class="${R_VAL} select-all">MG-7Q4K-2PXD</span>`);
    expect((html.match(/viewBox="-64 -64 640 640" aria-hidden="true"[^>]*><path fill="currentColor" d="M320 0c-17\.7/g) ?? []).length).toBe(2);
    expect(html).not.toContain("app.megga.ai/conditions");
  });
});

describe("le contact", () => {
  it("un compte suspendu : « Contactez le support », le support en lien vers l'adresse quand elle est posée", () => {
    expect(messageErreur("BANNED_USER")).toBe(T.compteSuspendu);
    const avec = renderToStaticMarkup(createElement(Message, { texte: T.compteSuspendu, contact: "support@megga.ai" }));
    expect(avec).toMatch(/^<p role="alert"[^>]*>Compte suspendu\.\nContactez <a href="mailto:support@megga\.ai"[^>]*>le support<\/a>\.<\/p>$/);
    const sans = renderToStaticMarkup(createElement(Message, { texte: T.compteSuspendu, contact: null }));
    expect(sans).not.toContain("<a");
    expect(sans).toContain(T.compteSuspendu.replaceAll(". ", ".\n"));
  });

  it("security.txt sur app.megga.ai et console.megga.ai : le contact, la politique sur le site, l'adresse canonique de l'hôte", async () => {
    vi.stubEnv("CONTACT_SECURITE", "support@megga.ai");
    vi.stubEnv("APP_URL", "https://app.megga.ai");
    vi.stubEnv("BETTER_AUTH_URL", "https://console.megga.ai");
    for (const hote of ["app.megga.ai", "console.megga.ai"]) {
      const r = await securityTxt(new Request(`https://${hote}/.well-known/security.txt`, { headers: { "x-forwarded-host": hote } }));
      expect(r.status).toBe(200);
      expect(r.headers.get("content-type")).toMatch(/^text\/plain/);
      const t = await r.text();
      expect(t).toMatch(/^Contact: mailto:support@megga\.ai$/m);
      expect(t).toMatch(/^Policy: https:\/\/megga\.ai\/mentions-legales\/#4-signaler-une-faille$/m);
      expect(t).toContain(`Canonical: https://${hote}/.well-known/security.txt`);
      const expire = Date.parse(t.match(/^Expires: (.+)$/m)![1]);
      expect(expire).toBeGreaterThan(Date.now() + 170 * 86_400_000);
      expect(expire).toBeLessThan(Date.now() + 190 * 86_400_000);
    }
    // Un hôte inconnu : l'adresse canonique reste celle de l'application.
    const ailleurs = await securityTxt(new Request("https://autre.example/.well-known/security.txt", { headers: { "x-forwarded-host": "autre.example" } }));
    expect(await ailleurs.text()).toContain("Canonical: https://app.megga.ai/.well-known/security.txt");
  });

  it("security.txt sans adresse posée, ou mal formée : rien, jamais une adresse inventée", async () => {
    for (const v of ["", "pas une adresse"]) {
      vi.stubEnv("CONTACT_SECURITE", v);
      expect((await securityTxt(new Request("https://app.megga.ai/.well-known/security.txt"))).status).toBe(404);
    }
  });
});
