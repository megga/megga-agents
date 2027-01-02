import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { POST as poserFile } from "@/app/api/clone/a-valider/route";
import { POST as poser } from "@/app/api/clone/entreprise/route";
import { ApercuFixe, EcranAValider } from "@/app/clone/(logiciel)/a-valider/ecran";
import { ReglagesGeneral } from "@/app/clone/(logiciel)/reglages/general";
import { sectionReglages } from "@/app/clone/(logiciel)/reglages/sections";
import { oublierSessions } from "@/lib/clone";
import { type ApercuQuestion, type Carte, carte, causeEnMots, longueurMax, phrase, serviceDe, texteCorrigeable, verbe } from "@/lib/clone-validation";
import type { Base } from "@/lib/donnees/base";
import { TC } from "@/lib/textes-clone";
import { baseEssai, membre } from "./admin/aides";

// Le pont avec l'agent d'une entreprise, côté console (docs/pont-agent-clone.md, partie 5d) : l'interrupteur des Réglages, avec
// ses droits relus à chaque appel, et la carte de la question d'un visiteur dans « À valider ». La porte du clone est simulée.

const etat = vi.hoisted(() => ({ db: undefined as unknown as Base, qui: null as string | null }));
vi.mock("server-only", () => ({}));
vi.mock("next/navigation", async (original) => ({ ...(await original<typeof import("next/navigation")>()), usePathname: () => "/clone/a-valider", useRouter: () => ({ push: vi.fn(), replace: vi.fn(), refresh: vi.fn() }) }));
vi.mock("@/lib/base", async (original) => ({ ...(await original<typeof import("@/lib/base")>()), pret: async () => etat.db, donnees: () => etat.db }));
const seance = () => (etat.qui ? { user: { id: etat.qui, email: `${etat.qui}@Megga.test`, name: etat.qui }, session: {} } : null);
vi.mock("@/lib/auth", async (original) => ({ ...(await original<typeof import("@/lib/auth")>()), session: async () => seance(), sessionDe: async () => seance() }));

const porte = { appels: [] as { chemin: string; corps: unknown; cle: string | null }[], statut: 200, reponse: {} as unknown, muette: false };
const JETON = "jeton-de-la-console-des-essais-32-caracteres-au-moins";

beforeEach(async () => {
  oublierSessions();
  Object.assign(porte, { statut: 200, reponse: { actif: true }, muette: false });
  porte.appels.length = 0;
  vi.spyOn(console, "error").mockImplementation(() => undefined);
  vi.stubEnv("ATELIER_URL", "http://atelier.test");
  vi.stubEnv("ATELIER_JETON", "jeton-megga");
  vi.stubEnv("CLONE_URL", "http://porte.test");
  vi.stubEnv("CLONE_JETON", JETON);
  vi.stubEnv("BETTER_AUTH_URL", "https://console.megga.ai");
  vi.stubEnv("APP_URL", "https://app.megga.ai");
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string, init: RequestInit = {}) => {
      const chemin = new URL(url).pathname;
      if (chemin === "/interne/session") return Response.json({ jeton: "session-porte" });
      porte.appels.push({ chemin, corps: init.body ? JSON.parse(String(init.body)) : undefined, cle: new Headers(init.headers).get("authorization") });
      if (porte.muette) return new Promise<Response>(() => {});
      return Response.json(porte.reponse, { status: porte.statut });
    }),
  );
  etat.db = await baseEssai();
  await etat.db.ecrire("UPDATE admin_role SET droits = ? WHERE id = 'administration'", JSON.stringify(["clients.voir", "versions.preparer"]));
  await membre(etat.db, { utilisateur: "fleuriste", role: "administration", externe: true, perimetre: ["fleuriste-geneve"] });
  await membre(etat.db, { utilisateur: "sans-clone", role: "administration", externe: true, perimetre: ["autre"] });
  await membre(etat.db, { utilisateur: "equipe", role: "administration", perimetre: ["fleuriste-geneve"] });
  await membre(etat.db, { utilisateur: "agence", role: "administration", externe: true, perimetre: ["a-un", "a-deux"] });
  for (const id of ["fleuriste", "equipe", "agence", "seul"]) await etat.db.ecrire("INSERT INTO clone_compte (utilisateur, titulaire, zone, cree_le) VALUES (?, ?, 'europe', 'x')", id, `t_${id}`);
  etat.qui = "fleuriste";
});
afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

const basculer = (corps: unknown, origine = "https://app.megga.ai") =>
  poser(new Request("https://app.megga.ai/api/clone/entreprise", { method: "POST", headers: { "content-type": "application/json", origin: origine }, body: JSON.stringify(corps) }));

describe("l'interrupteur : ses droits", () => {
  it("allumé ou éteint au nom du compte connecté ; l'entreprise et l'adresse ne viennent jamais du navigateur", async () => {
    const r = await basculer({ actif: true, client: "autre", titulaire: "t_seul", gestionnaire: "chef@ailleurs.test" });
    expect([r.status, await r.json()]).toEqual([200, { actif: true }]);
    expect(porte.appels).toEqual([{ chemin: "/interne/pont", corps: { titulaire: "t_fleuriste", client: "fleuriste-geneve", gestionnaire: "fleuriste@megga.test", actif: true }, cle: `Bearer ${JETON}` }]);
    porte.reponse = { actif: false };
    expect(await (await basculer({ actif: false })).json()).toEqual({ actif: false });
    expect(porte.appels[1].corps).toEqual({ titulaire: "t_fleuriste", actif: false });
  });

  it("sans clone, sans entreprise, l'équipe de MEGGA, plusieurs entreprises : 403, rien ne part", async () => {
    for (const qui of ["sans-clone", "seul", "equipe", "agence"]) {
      etat.qui = qui;
      expect((await basculer({ actif: true })).status, qui).toBe(403);
    }
    expect(porte.appels).toEqual([]);
  });

  it("sans l'espace d'une seule entreprise, éteindre reste possible à qui a un clone, et à lui seul", async () => {
    porte.reponse = { actif: false };
    for (const qui of ["seul", "agence"]) {
      etat.qui = qui;
      expect((await basculer({ actif: false, titulaire: "t_fleuriste" })).status, qui).toBe(200);
      expect(porte.appels.pop()).toMatchObject({ chemin: "/interne/pont", corps: { titulaire: `t_${qui}`, actif: false } });
    }
    etat.qui = "sans-clone";
    expect((await basculer({ actif: false })).status).toBe(403);
    expect(porte.appels).toEqual([]);
  });

  it("sans session : 401 ; d'une autre origine : 403 ; autre chose que vrai ou faux : 400 ; rien ne part", async () => {
    expect((await basculer({ actif: true }, "https://ailleurs.example")).status).toBe(403);
    for (const actif of ["true", 1, null, undefined]) expect((await basculer({ actif })).status).toBe(400);
    etat.qui = null;
    expect((await basculer({ actif: true })).status).toBe(401);
    expect(porte.appels).toEqual([]);
  });

  it("un refus ou une panne de la porte : jamais « allumé » par défaut", async () => {
    for (const [statut, attendu] of [[409, 409], [404, 503], [500, 503]]) {
      porte.statut = statut;
      const r = await basculer({ actif: true });
      expect([r.status, await r.json()]).toEqual([attendu, { erreur: TC.erreurGenerale }]);
    }
    porte.statut = 200;
    porte.reponse = {};
    expect((await basculer({ actif: true })).status).toBe(503);
  });
});

describe("l'interrupteur dans Général", () => {
  const page = async () => {
    const e = { etape: "pret", utilisateur: etat.qui, prenom: "Ondine", lien: { titulaire: `t_${etat.qui}`, zone: "europe" }, deuxFacteurs: false } as unknown as Parameters<typeof sectionReglages>[0];
    return ((await sectionReglages(e, "general", undefined, {})).contenu as React.ReactElement<{ questions: boolean | null }>).props.questions;
  };
  const rendu = (questions: boolean | null) => renderToStaticMarkup(createElement(ReglagesGeneral, { prenom: "Ondine", courriel: "o@megga.test", pause: null, questions }));

  it("la page lit l'état chez la porte, pour ce compte", async () => {
    expect(await page()).toBe(true);
    porte.reponse = { actif: false };
    expect(await page()).toBe(false);
    // La page lit aussi l'état de la pause : l'appel du pont se cherche, son rang ne compte pas.
    expect(porte.appels.find((a) => a.chemin === "/interne/pont/etat")).toMatchObject({ corps: { titulaire: "t_fleuriste" } });
  });

  it("sans entreprise : la ligne ne se montre que si un lien est resté allumé ; une panne ou une porte d'avant le pont : rien non plus", async () => {
    for (const qui of ["seul", "equipe", "agence"]) {
      etat.qui = qui;
      porte.reponse = { actif: false };
      expect(await page(), qui).toBeNull();
      porte.reponse = { actif: true };
      expect(await page(), qui).toBe(true);
    }
    etat.qui = "fleuriste";
    porte.statut = 404;
    expect(await page()).toBeNull();
    porte.statut = 200;
    porte.reponse = { actif: "oui" };
    expect(await page()).toBeNull();
  });

  it("une porte muette ne retient pas la page", async () => {
    porte.muette = true;
    const debut = Date.now();
    expect(await page()).toBeNull();
    expect(Date.now() - debut).toBeLessThan(4_000);
  });

  it("la ligne dit ce qu'elle engage, et seulement pour un compte qui a une entreprise", () => {
    const html = rendu(true);
    expect(html).toContain(TC.questionsEntreprise.replaceAll("'", "&#x27;"));
    expect(html).toMatch(/role="switch" aria-checked="true" aria-label="Recevoir les questions/);
    expect(html).toContain("vous la validez avant l&#x27;envoi");
    expect(rendu(false)).toMatch(/role="switch" aria-checked="false" aria-label="Recevoir les questions/);
    expect(rendu(null)).not.toContain("Recevoir les questions");
  });
});

describe("la question d'un visiteur dans « À valider »", () => {
  const LONGUE = `Bonjour,\nla villa est-elle libre en mai ? ${"Encore un mot. ".repeat(30)}FIN`;
  const a: ApercuQuestion = { outil: "repondre_question", question: LONGUE, de: "Anna", sujet: "la villa", corps: "Oui, elle est libre en mai." };
  const c: Carte = { id: 7, domaine: "entreprise", genre: "envoyer", outil: "repondre_question", apercu: a, cause: { genre: "entreprise" }, motif: "contenu", lot: false, cree: "2026-12-27T10:00:00Z", expire: "2026-12-28T10:00:00Z" };

  it("ses mots : à qui, d'où elle vient, et le geste", () => {
    expect([phrase(a), phrase({ ...a, de: null }), phrase({ ...a, de: "  " })]).toEqual(["Répondre à Anna", "Répondre à un visiteur", "Répondre à un visiteur"]);
    expect(causeEnMots(c.cause, a)).toBe("Question reçue par l'agent de votre entreprise");
    expect(verbe(a)).toBe("Envoyer la réponse");
    expect(serviceDe(c, ["gmail"])).toEqual({ nom: "Votre entreprise", logo: null });
  });

  it("l'écran montre la question et la réponse en entier, avec « Modifier »", () => {
    const html = renderToStaticMarkup(createElement(EcranAValider, { initial: [c] }));
    expect(html).toContain(LONGUE);
    expect(html).toContain(a.corps);
    for (const mot of ["Modifier", "Envoyer la réponse"]) expect(html).toContain(`>${mot}<`);
    // Écarter : une croix, nommée, et jamais un bouton de plus.
    expect(html).toContain('aria-label="Écarter" title="Écarter"');
    expect(html).not.toContain(">Écarter<");
    expect(texteCorrigeable(a)).toBe(a.corps);
    expect(longueurMax(a)).toBe(1500);
  });

  it("jamais en lot : la carte le perd même si la porte le dit, l'écran ne le propose pas, la route le refuse", async () => {
    expect(carte({ ...c, lot: true }).lot).toBe(false);
    const html = renderToStaticMarkup(createElement(EcranAValider, { initial: [1, 2, 3].map((id) => carte({ ...c, id, lot: true })) }));
    expect(html).not.toContain("Tout valider");
    const r = await poserFile(new Request("https://app.megga.ai/api/clone/a-valider", { method: "POST", headers: { "content-type": "application/json", origin: "https://app.megga.ai" }, body: JSON.stringify({ geste: "lot", domaine: "entreprise", genre: "envoyer", ids: [7] }) }));
    expect(r.status).toBe(400);
    expect(porte.appels).toEqual([]);
  });

  it("répondue ailleurs, le lien éteint, trop longue : l'écran le dit", async () => {
    porte.statut = 400;
    for (const [erreur, attendu] of [["question déjà close : rien ne part", TC.dejaTraitee], ["pont éteint : rien ne part", TC.dejaTraitee], ["réponse trop longue (1500 signes au plus) : rien ne part", TC.reponseLongue]]) {
      porte.reponse = { erreur };
      const r = await poserFile(new Request("https://app.megga.ai/api/clone/a-valider", { method: "POST", headers: { "content-type": "application/json", origin: "https://app.megga.ai" }, body: JSON.stringify({ geste: "oui", id: 7 }) }));
      expect([r.status, await r.json()]).toEqual([409, { erreur: attendu }]);
    }
  });

  it("au journal, une fois le texte retiré : ni question, ni champ vide", () => {
    expect(renderToStaticMarkup(createElement(ApercuFixe, { apercu: { ...a, question: "", sujet: null } }))).toBe("");
  });
});
