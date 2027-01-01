import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { POST as ajouter } from "@/app/api/clone/regles/route";
import { POST as repondre } from "@/app/api/clone/regles/[id]/route";
import { avantDeCorriger, PortraitVue } from "@/app/clone/(logiciel)/gestes";
import { oublierSessions } from "@/lib/clone";
import type { Portrait } from "@/lib/clone-accueil";
import { confirmationDe, decisionDe, DOMAINES_REGLE, domaineRegle, etatRegle, lieuRegle, MOTIF_MAX, motifDe, nouvelleRegleDe, REGLE_MAX } from "@/lib/clone-regles";
import { TC } from "@/lib/textes-clone";
import { DOMAINES, normaliser, termesDuMotif } from "../../clone/src/titulaire/autonomie";

// Les règles du titulaire dans le Portrait : ce que chacune fait, relu sans confiance ; ajouter une règle, confirmer ses mots, en
// donner d'autres, ne rien bloquer ; les refus en mots. La porte est simulée ; la fenêtre et les clics : clone-clics.test.ts.

const etat = vi.hoisted(() => ({ titulaire: "t_essai" as string | null }));
vi.mock("@/lib/clone-session", () => ({ titulaireDe: async () => (etat.titulaire ? { utilisateur: "u1", lien: { titulaire: etat.titulaire, zone: "europe" } } : null) }));
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: () => {} }) }));

const porte = { appels: [] as { methode: string; chemin: string; corps?: unknown }[], statut: 200, reponse: {} as unknown };
beforeEach(() => {
  oublierSessions();
  etat.titulaire = "t_essai";
  porte.appels.length = 0;
  porte.statut = 200;
  porte.reponse = { id: 4 };
  vi.stubEnv("CLONE_URL", "http://porte.test");
  vi.stubEnv("CLONE_JETON", "jeton-de-la-console-des-essais-32-caracteres-au-moins");
  vi.stubEnv("BETTER_AUTH_URL", "https://console.megga.ai");
  vi.stubEnv("APP_URL", "https://app.megga.ai");
  vi.spyOn(console, "error").mockImplementation(() => {});
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string, init: RequestInit) => {
      const u = new URL(url);
      if (u.pathname === "/interne/session") return Response.json({ jeton: "session-porte" });
      porte.appels.push({ methode: init.method ?? "GET", chemin: u.pathname, corps: init.body ? JSON.parse(String(init.body)) : undefined });
      return Response.json(porte.reponse, { status: porte.statut });
    }),
  );
});
afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

type Regle = Portrait["regles"][number];
const regle = (x: Partial<Regle> = {}): Regle => ({ id: 4, texte: "Jamais de virement", domaine: null, active: true, motif: null, dure: true, traduction: null, ...x });
const PROPOSEE = regle({ traduction: { etat: "proposee", termes: ["virement", "iban"], domaine: "mails" } });

describe("l'état d'une règle", () => {
  it("dit ce qu'elle fait dans le moteur", () => {
    expect(etatRegle(regle({ motif: "virement|iban" }))).toEqual({ etat: "active", mots: ["virement", "iban"] });
    expect(etatRegle(PROPOSEE)).toEqual({ etat: "proposee", mots: ["virement", "iban"] });
    expect(etatRegle(regle({ traduction: { etat: "a_traduire", essais: 1 } }))).toEqual({ etat: "attente" });
    expect(etatRegle(regle({ traduction: { etat: "consigne", echec: true } }))).toEqual({ etat: "consigne" });
    // Une façon d'écrire apprise a un motif à elle : ce n'est pas un interdit.
    expect(etatRegle(regle({ dure: false, motif: "bonjour" }))).toEqual({ etat: "preference" });
  });

  it("illisible, ne dit jamais qu'elle bloque ni qu'elle attend une réponse", () => {
    for (const x of [{ traduction: "x" }, { traduction: { etat: "proposee" } }, { traduction: { etat: "proposee", termes: [] } }, { traduction: { etat: "proposee", termes: [3, " "] } }, { traduction: { etat: "autre" } }, { motif: " | " }, { traduction: undefined }])
      expect(etatRegle(regle(x)), JSON.stringify(x)).toEqual({ etat: "consigne" });
  });

  it("s'applique où le titulaire l'a dit, sinon où le clone l'a deviné", () => {
    expect(domaineRegle(PROPOSEE)).toBe("mails");
    expect(domaineRegle({ ...PROPOSEE, domaine: "agenda" })).toBe("agenda");
    expect(domaineRegle(regle({ domaine: "autre" }))).toBeNull();
    // Chaque domaine d'une règle existe dans le moteur.
    for (const d of DOMAINES_REGLE) expect(DOMAINES as readonly string[]).toContain(d);
    // Un domaine du moteur que l'écran ne propose pas n'est pas « partout ».
    expect([lieuRegle(PROPOSEE), lieuRegle(regle()), lieuRegle(regle({ domaine: "memoire" })), lieuRegle(regle({ traduction: { etat: "proposee", termes: ["iban"], domaine: null } }))]).toEqual(["mails", "partout", "autre", "partout"]);
  });

  it("une virgule dans un terme proposé n'en fait pas deux : la règle ne bloque pas plus que ce que le clone a trouvé", () => {
    const r = regle({ traduction: { etat: "proposee", termes: ["Dupont, Jean", "a|b", "rendez-vous\ndu soir", ","], domaine: null } });
    const e = etatRegle(r);
    expect(e).toEqual({ etat: "proposee", mots: ["Dupont Jean", "a b", "rendez-vous du soir"] });
    // Renvoyés tels quels (« Confirmer ») ou repris dans le champ (« Changer les mots »), ils restent autant de termes.
    expect(motifDe("mots" in e ? e.mots.join(", ") : "")).toBe("Dupont Jean|a b|rendez-vous du soir");
    // Le moteur cherche l'un comme l'autre.
    expect(normaliser("Dupont Jean")).toBe(normaliser("Dupont, Jean"));
  });

  it("confirmer envoie les mots et le domaine lus ; un domaine qu'on ne sait pas nommer reste celui de la porte", () => {
    expect(confirmationDe(PROPOSEE)).toEqual({ decision: "accepter", mots: "virement, iban", domaine: "mails" });
    expect(confirmationDe(regle({ traduction: { etat: "proposee", termes: ["iban"], domaine: null } }))).toEqual({ decision: "accepter", mots: "iban", domaine: null });
    expect(confirmationDe(regle({ traduction: { etat: "proposee", termes: ["iban"], domaine: "memoire" } }))).toEqual({ decision: "accepter", mots: "iban" });
    // La route la relit et l'accepte.
    expect(decisionDe(confirmationDe(PROPOSEE))).toEqual({ decision: "accepter", motif: "virement|iban", domaine: "mails" });
  });
});

describe("les mots saisis", () => {
  it("se séparent par des virgules, sans doublon ni blanc", () => {
    expect(motifDe(" virement ,  rendez-vous  du soir,, virement\niban ")).toBe("virement|rendez-vous du soir|iban");
    expect(motifDe(" , ")).toBe("");
  });

  it("refusés comme dans le moteur : trop courts, trop longs, avec un signe de recherche", () => {
    for (const s of ["a", "virement, x", "!!", "vire(ment)", "vire*", "a.b?", `${"m".repeat(MOTIF_MAX + 1)}`]) expect(motifDe(s), s).toBeNull();
    expect(motifDe("m".repeat(MOTIF_MAX))).toHaveLength(MOTIF_MAX);
    // Ce que l'écran laisse partir, le moteur l'accepte ; ce qu'il refuse, le moteur le refuse aussi.
    for (const s of ["virement, iban", "été, l'été", "a1", "É B", "日本", "a", "é", "!!", "vire*", "(ok)", "a.b?", "m".repeat(MOTIF_MAX), "m".repeat(MOTIF_MAX + 1)])
      expect(motifDe(s) !== null, s).toBe(termesDuMotif(s.split(/, /).join("|")) !== null);
  });
});

describe("ce que l'écran envoie, relu", () => {
  it("une nouvelle règle : son texte, ses mots et où elle s'applique, rien d'autre", () => {
    expect(nouvelleRegleDe({ texte: "  Jamais de virement ", mots: "virement, iban", domaine: "mails", active: false })).toEqual({ texte: "Jamais de virement", domaine: "mails", motif: "virement|iban" });
    expect(nouvelleRegleDe({ texte: "Jamais de virement", mots: "", domaine: null })).toEqual({ texte: "Jamais de virement" });
    for (const v of [null, [], {}, { texte: " " }, { texte: 3 }, { texte: "x".repeat(REGLE_MAX + 1) }, { texte: "Ok", mots: 3 }, { texte: "Ok", mots: "a" }, { texte: "Ok", domaine: "mail" }]) expect(nouvelleRegleDe(v), JSON.stringify(v)?.slice(0, 60)).toBeNull();
  });

  it("une réponse : confirmer, avec ou sans ses mots, ou ne rien bloquer", () => {
    expect(decisionDe({ decision: "accepter" })).toEqual({ decision: "accepter" });
    expect(decisionDe({ decision: "accepter", mots: "iban", domaine: null })).toEqual({ decision: "accepter", motif: "iban", domaine: null });
    expect(decisionDe({ decision: "consigne", mots: "iban" })).toEqual({ decision: "consigne" });
    for (const v of [null, {}, { decision: "refuser" }, { decision: "accepter", mots: "a" }, { decision: "accepter", domaine: 1 }]) expect(decisionDe(v), JSON.stringify(v)).toBeNull();
  });
});

const requete = (chemin: string, corps: unknown, origine = "https://app.megga.ai") =>
  new Request(`https://app.megga.ai${chemin}`, { method: "POST", headers: { "content-type": "application/json", origin: origine }, body: JSON.stringify(corps) });
const params = (id: string) => ({ params: Promise.resolve({ id }) });

describe("api/clone/regles", () => {
  it("ajoute une règle, et confirme la sienne", async () => {
    porte.statut = 201;
    const r = await ajouter(requete("/api/clone/regles", { texte: "Jamais de virement", mots: "virement, iban", domaine: "mails" }));
    expect(r.status).toBe(201);
    expect(r.headers.get("cache-control")).toBe("no-store");
    porte.statut = 200;
    expect((await repondre(requete("/api/clone/regles/4", { decision: "accepter" }), params("4"))).status).toBe(200);
    expect((await repondre(requete("/api/clone/regles/4", { decision: "consigne" }), params("4"))).status).toBe(200);
    expect(porte.appels).toEqual([
      { methode: "POST", chemin: "/regles", corps: { texte: "Jamais de virement", domaine: "mails", motif: "virement|iban" } },
      { methode: "POST", chemin: "/regles/4", corps: { decision: "accepter" } },
      { methode: "POST", chemin: "/regles/4", corps: { decision: "consigne" } },
    ]);
  });

  it("refuse avant la porte : une autre origine (403), sans session (401), une adresse douteuse (404), un corps faux (400)", async () => {
    expect((await ajouter(requete("/api/clone/regles", { texte: "Ok" }, "https://ailleurs.test"))).status).toBe(403);
    expect((await repondre(requete("/api/clone/regles/4", { decision: "accepter" }, "https://ailleurs.test"), params("4"))).status).toBe(403);
    for (const id of ["0", "x", "01", "../5"]) expect((await repondre(requete("/api/clone/regles/x", { decision: "accepter" }), params(id))).status, id).toBe(404);
    expect((await ajouter(requete("/api/clone/regles", { texte: "" }))).status).toBe(400);
    expect((await repondre(requete("/api/clone/regles/4", { decision: "oui" }), params("4"))).status).toBe(400);
    etat.titulaire = null;
    expect((await ajouter(requete("/api/clone/regles", { texte: "Ok" }))).status).toBe(401);
    expect((await repondre(requete("/api/clone/regles/4", { decision: "accepter" }), params("4"))).status).toBe(401);
    expect(porte.appels).toHaveLength(0);
  });

  it("dit les refus de la porte avec nos mots", async () => {
    for (const [statut, erreur, attendu, texte] of [
      [400, "règle invalide : un secret n'est jamais retenu", 400, TC.erreurSecret],
      [400, "règle invalide : à redire sans le détail personnel", 400, TC.regles.tropPersonnelle],
      [400, "motif invalide : des mots séparés par |, 200 signes au plus", 400, TC.regles.motsRefuses],
      [400, "traduction attendue : la règle n'est pas encore traduite ; donnez vos termes", 409, TC.regles.pasPrete],
      [400, "règle introuvable", 404, TC.regles.introuvable],
      [400, "règle déjà active", 409, TC.regles.dejaConfirmee],
      [400, "domaine inconnu", 400, TC.erreurChamps],
      [401, "session", 401, TC.erreurGenerale],
      [429, "trop", 429, TC.erreurTropDeDemandes],
      [500, "détail interne", 503, TC.erreurGenerale],
    ] as const) {
      porte.statut = statut;
      porte.reponse = { erreur };
      oublierSessions();
      const r = await repondre(requete("/api/clone/regles/4", { decision: "accepter" }), params("4"));
      expect([r.status, await r.json()], erreur).toEqual([attendu, { erreur: texte }]);
    }
  });
});

describe("les règles à l'écran", () => {
  const vue = (regles: Regle[]) =>
    renderToStaticMarkup(createElement(PortraitVue, { portrait: { prenom: "Camille", faits: [], personnes: [], regles, missions: [], styles: [] }, relire: async () => {} })).replaceAll("&#x27;", "'");

  it("à confirmer : ses mots, où elle s'applique, et les trois réponses", () => {
    const h = vue([PROPOSEE]);
    expect(h).toContain("Mots trouvés\u00A0: virement, iban. Un e-mail qui en contient un attend votre accord. Confirmez, et il sera refusé.");
    expect(h).toContain(TC.aConfirmer);
    expect(h).toContain(TC.domaines.mails);
    for (const b of [TC.regles.confirmer, TC.regles.changer, TC.regles.rienBloquer, TC.corriger, TC.retirer]) expect(h).toContain(`>${b}</button>`);
  });

  it("confirmée, en attente ou simple consigne : ce qu'elle fait, sans rien à confirmer", () => {
    for (const [r, texte] of [
      [regle({ motif: "virement|iban" }), "Votre clone refuse toute action qui contient\u00A0: virement, iban."],
      [regle({ traduction: { etat: "a_traduire" } }), "Votre clone cherche les mots à bloquer. D'ici là, il suit cette règle sans rien bloquer."],
      [regle({ traduction: { etat: "consigne" } }), TC.regles.consigne],
    ] as const) {
      const h = vue([r]);
      expect(h).toContain(texte);
      expect(h).not.toContain(TC.aConfirmer);
      expect(h).not.toContain(`>${TC.regles.confirmer}</button>`);
    }
    expect(vue([regle({ dure: false, motif: "bonjour" })])).not.toContain("data-etat");
  });

  it("ne promet que ce que son domaine bloque : hors de « Partout », jamais « toute action » tout court", () => {
    const actives = Object.fromEntries([null, "mails", "agenda", "administratif", "memoire"].map((domaine) => [String(domaine), vue([regle({ motif: "iban", domaine })])]));
    expect(actives.null).toContain("Votre clone refuse toute action qui contient\u00A0: iban.");
    expect(actives.mails).toContain("Votre clone refuse tout e-mail qui contient\u00A0: iban. Vos autres applications connectées ne sont pas concernées.");
    expect(actives.agenda).toContain("Votre clone refuse tout événement qui contient\u00A0: iban. Vos autres applications connectées ne sont pas concernées.");
    expect(actives.administratif).toContain("Dans vos applications connectées, hors boîte mail et agenda, votre clone refuse toute action qui contient\u00A0: iban.");
    expect(actives.memoire).toContain("Votre clone refuse certaines actions qui contiennent\u00A0: iban.");
    for (const d of ["mails", "agenda", "memoire"]) expect(actives[d], d).not.toContain("toute action");
  });

  it("corriger une règle qui bloque dit qu'elle ne bloquera plus rien jusqu'aux nouveaux mots", () => {
    expect(avantDeCorriger({ regle: PROPOSEE })).toBe("Si vous changez le texte, votre clone cherche de nouveaux mots. Tant qu'il ne les a pas trouvés, cette règle ne bloque rien.");
    expect(avantDeCorriger({ regle: regle({ motif: "iban" }) })).toBe("Si vous changez le texte, votre clone cherche de nouveaux mots. Tant qu'il ne les a pas trouvés, cette règle ne bloque rien, sauf si vous aviez donné ses mots en l'ajoutant.");
    for (const r of [undefined, regle({ traduction: { etat: "a_traduire" } }), regle({ traduction: { etat: "consigne" } }), regle({ dure: false, motif: "bonjour" })]) expect(avantDeCorriger({ regle: r })).toBeNull();
  });

  it("sans aucune règle, on peut en ajouter une ; une règle inactive ne se montre pas", () => {
    expect(vue([])).toContain(`>${TC.regles.ajouter}</button>`);
    expect(vue([])).toContain(TC.portraitVide);
    expect(vue([regle({ active: false })])).not.toContain("Jamais de virement");
  });
});
