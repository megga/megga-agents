import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { POST as lancer } from "@/app/api/clone/routines/[id]/lancer/route";
import { DELETE as supprimer, PUT as modifier } from "@/app/api/clone/routines/[id]/route";
import { POST as creer, GET as lire } from "@/app/api/clone/routines/route";
import { oublierSessions } from "@/lib/clone";
import { ecritureRoutineDe, routineDe, routinesDe } from "@/lib/clone-routines";
import { TC } from "@/lib/textes-clone";

// Le Journal, « Prévu » (P4, pièce 2) : les routines du titulaire relues champ par champ, l'écriture relue avant la porte
// (l'agent, la consigne, la fréquence, l'activité, rien d'autre), les routes qui ne transmettent que cela et disent les refus
// de la porte avec leurs propres mots. La porte est simulée.

const etat = vi.hoisted(() => ({ titulaire: "t_essai" as string | null }));
vi.mock("@/lib/clone-session", () => ({
  titulaireDe: async () => (etat.titulaire ? { utilisateur: "u1", lien: { titulaire: etat.titulaire, zone: "europe" } } : null),
  preuvePlancher: async (t: { forte?: number }) => t.forte,
  facteursDuTitulaire: async () => ({ cle: false, code: false }),
}));

const porte = { appels: [] as { methode: string; chemin: string; corps?: unknown }[], statut: 200, reponse: {} as unknown };

beforeEach(() => {
  oublierSessions();
  etat.titulaire = "t_essai";
  porte.appels.length = 0;
  porte.statut = 200;
  porte.reponse = {};
  vi.stubEnv("CLONE_URL", "http://porte.test");
  vi.stubEnv("CLONE_JETON", "jeton-de-la-console-des-essais-32-caracteres-au-moins");
  vi.stubEnv("BETTER_AUTH_URL", "https://console.megga.ai");
  vi.stubEnv("APP_URL", "https://app.megga.ai");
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
});

/** Une routine telle que la porte la rend (clone/src/titulaire/routines.ts, vue). */
const brute = {
  id: 3,
  agent: 1,
  titre: null,
  consigne: "lis les mails de la nuit et réponds à ceux que tu sais traiter, sans jamais rien envoyer qui engage le titulaire",
  frequence: { jour: "06:30" },
  active: true,
  prochaine: 1_765_000_000_000,
  derniere: 1_764_900_000_000,
  dernier_etat: "a_valider",
  derniere_tache: "tache-1",
  derniere_reponse: "8 réponses envoyées.",
};

describe("une routine relue", () => {
  it("garde ses champs et la tâche de la dernière fois, sans rien d'inconnu ; le titre manquant vient de la consigne, coupé", () => {
    const r = routineDe({ ...brute, inconnu: "x" });
    expect(r).toEqual({
      id: 3,
      agent: 1,
      titre: "Lis les mails de la nuit et réponds à ceux…",
      consigne: brute.consigne,
      frequence: { jour: "06:30" },
      active: true,
      prochaine: 1_765_000_000_000,
      derniere: 1_764_900_000_000,
      etat: "a_valider",
      reponse: "8 réponses envoyées.",
      tache: "tache-1",
      lancee: false,
      relais: false,
      relaisEtat: null,
      relaisReponse: null,
    });
    // Lancée seulement si la porte le dit, par un vrai booléen.
    expect(routineDe({ ...brute, lancee: true })?.lancee).toBe(true);
    for (const faux of ["true", 1, null]) expect(routineDe({ ...brute, lancee: faux })?.lancee).toBe(false);
    expect(routineDe({ ...brute, titre: "Trier les mails" })?.titre).toBe("Trier les mails");
    // La tâche à la forme que le clone accepte (GET /trace), sinon rien.
    for (const faux of ["", "a b", "x".repeat(101), "../journal", 4, null]) expect(routineDe({ ...brute, derniere_tache: faux })?.tache).toBeNull();
  });

  it("refuse une routine illisible ; un état ou un instant inconnu devient null ; les caractères invisibles partent", () => {
    for (const faux of [null, [], { ...brute, id: 0 }, { ...brute, agent: "1" }, { ...brute, active: 1 }, { ...brute, frequence: { jour: "6h" } }, { ...brute, consigne: "" }, { ...brute, consigne: 4 }])
      expect(routineDe(faux), JSON.stringify(faux)).toBeNull();
    const r = routineDe({ ...brute, dernier_etat: "inconnu", prochaine: -1, derniere: "hier", derniere_reponse: "", consigne: "a‮b\nc\u0007d" });
    expect([r?.etat, r?.prochaine, r?.derniere, r?.reponse, r?.consigne]).toEqual([null, null, null, null, "a b\nc d"]);
    expect(routineDe({ ...brute, consigne: "x".repeat(5000) })?.consigne).toHaveLength(2000);
  });

  it("le relais au clone : son drapeau, son état connu, sa réponse ; rien d'une porte d'avant", () => {
    expect(routineDe({ ...brute, agent: 2, relais: true, relais_etat: "a_valider", relais_reponse: "Un mail prêt." })).toMatchObject({ relais: true, relaisEtat: "a_valider", relaisReponse: "Un mail prêt." });
    for (const e of ["en_cours", "sans_remise"]) expect(routineDe({ ...brute, relais: true, relais_etat: e })?.relaisEtat).toBe(e);
    expect(routineDe({ ...brute, dernier_etat: "en_cours" })?.etat).toBeNull();
    expect(routineDe({ ...brute, relais: 1, relais_etat: "inconnu", relais_reponse: 4 })).toMatchObject({ relais: false, relaisEtat: null, relaisReponse: null });
  });

  it("la liste : chaque routine une fois, les illisibles laissées", () => {
    expect(routinesDe([brute, { ...brute }, { ...brute, id: 4, frequence: "x" }, { ...brute, id: 5 }]).map((r) => r.id)).toEqual([3, 5]);
    expect(routinesDe({})).toEqual([]);
  });
});

describe("l'écriture relue avant la porte", () => {
  it("création : l'agent, la consigne et la fréquence, rien d'autre", () => {
    expect(ecritureRoutineDe({ agent: 2, consigne: "  Relance  ", frequence: { semaine: [4, 1], heure: "09:00" }, titre: "x", active: false, tache: "t" }, true)).toBeNull();
    expect(ecritureRoutineDe({ agent: 2, consigne: "  Relance  ", frequence: { semaine: [4, 1], heure: "09:00" }, tache: "t" }, true)).toEqual({ agent: 2, consigne: "Relance", frequence: { semaine: [1, 4], heure: "09:00" } });
    for (const faux of [{}, { agent: 2, consigne: "x" }, { agent: 0, consigne: "x", frequence: { jour: "09:00" } }, { agent: 2, consigne: " ", frequence: { jour: "09:00" } }, { agent: 2, consigne: "x".repeat(2001), frequence: { jour: "09:00" } }])
      expect(ecritureRoutineDe(faux, true), JSON.stringify(faux)).toBeNull();
  });

  it("modification : chaque champ facultatif, l'activité comprise ; rien à écrire, rien ne part", () => {
    expect(ecritureRoutineDe({ active: false }, false)).toEqual({ active: false });
    expect(ecritureRoutineDe({ frequence: { mois: 3, heure: "06:50" }, autre: 1 }, false)).toEqual({ frequence: { mois: 3, heure: "06:50" } });
    expect(ecritureRoutineDe({}, false)).toBeNull();
    expect(ecritureRoutineDe({ active: "non" }, false)).toBeNull();
    expect(ecritureRoutineDe({ frequence: { mois: 29, heure: "06:50" } }, false)).toBeNull();
  });
});

describe("les routes des routines", () => {
  const ecrit = (methode: string, chemin: string, corps?: unknown, origine = "https://app.megga.ai") =>
    new Request(`https://app.megga.ai${chemin}`, { method: methode, headers: { "content-type": "application/json", origin: origine }, ...(corps === undefined ? {} : { body: JSON.stringify(corps) }) });
  const params = (id: string) => ({ params: Promise.resolve({ id }) });

  it("lire : la liste relue, sans cache", async () => {
    porte.reponse = [brute, { autre: true }];
    const r = await lire(new Request("https://app.megga.ai/api/clone/routines"));
    expect(r.status).toBe(200);
    expect(r.headers.get("cache-control")).toBe("no-store");
    expect(((await r.json()) as { id: number; tache?: string; derniere_tache?: string }[]).map((x) => [x.id, x.tache, x.derniere_tache])).toEqual([[3, "tache-1", undefined]]);
    expect(porte.appels).toEqual([{ methode: "GET", chemin: "/routines", corps: undefined }]);
    porte.statut = 500;
    expect((await lire(new Request("https://app.megga.ai/api/clone/routines"))).status).toBe(503);
    etat.titulaire = null;
    expect((await lire(new Request("https://app.megga.ai/api/clone/routines"))).status).toBe(401);
  });

  it("créer, modifier, supprimer : seuls les champs permis partent, par la bonne méthode", async () => {
    porte.reponse = brute;
    const c = await creer(ecrit("POST", "/api/clone/routines", { agent: 1, consigne: "Trie", frequence: { jour: "06:30" }, derniere_tache: "t", prochaine: 1 }));
    expect(c.status).toBe(201);
    const m = await modifier(ecrit("PUT", "/api/clone/routines/3", { active: false, consigne: undefined, agent: undefined, id: 9 }), params("3"));
    expect(m.status).toBe(200);
    expect(((await m.json()) as { id: number }).id).toBe(3);
    const s = await supprimer(ecrit("DELETE", "/api/clone/routines/3"), params("3"));
    expect([s.status, await s.json()]).toEqual([200, { supprime: true }]);
    expect(porte.appels).toEqual([
      { methode: "POST", chemin: "/routines", corps: { agent: 1, consigne: "Trie", frequence: { jour: "06:30" } } },
      { methode: "PUT", chemin: "/routines/3", corps: { active: false } },
      { methode: "DELETE", chemin: "/routines/3", corps: undefined },
    ]);
  });

  it("relues avant la porte : corps, numéro, même origine, titulaire de la session", async () => {
    for (const faux of [{}, { agent: 1, consigne: "x" }, { agent: 1, consigne: "x", frequence: { jour: "09:00" }, active: true }]) expect((await creer(ecrit("POST", "/api/clone/routines", faux))).status, JSON.stringify(faux)).toBe(400);
    expect((await modifier(ecrit("PUT", "/api/clone/routines/3", {}), params("3"))).status).toBe(400);
    for (const id of ["0", "03", "x", "99999999999"]) {
      expect((await modifier(ecrit("PUT", `/api/clone/routines/${id}`, { active: true }), params(id))).status, id).toBe(404);
      expect((await supprimer(ecrit("DELETE", `/api/clone/routines/${id}`), params(id))).status, id).toBe(404);
    }
    expect((await creer(ecrit("POST", "/api/clone/routines", { agent: 1, consigne: "x", frequence: { jour: "09:00" } }, "https://ailleurs.test"))).status).toBe(403);
    expect((await modifier(ecrit("PUT", "/api/clone/routines/3", { active: true }, "https://ailleurs.test"), params("3"))).status).toBe(403);
    expect((await supprimer(ecrit("DELETE", "/api/clone/routines/3", undefined, "https://ailleurs.test"), params("3"))).status).toBe(403);
    etat.titulaire = null;
    expect((await creer(ecrit("POST", "/api/clone/routines", { agent: 1, consigne: "x", frequence: { jour: "09:00" } }))).status).toBe(401);
    expect((await supprimer(ecrit("DELETE", "/api/clone/routines/3"), params("3"))).status).toBe(401);
    expect(porte.appels).toEqual([]);
  });

  it("lancer maintenant : un POST sans rien d'autre que le numéro ; relu avant la porte ; ses refus en mots", async () => {
    porte.statut = 202;
    porte.reponse = { lancee: true, secret: "x" };
    const r = await lancer(ecrit("POST", "/api/clone/routines/3/lancer", { agent: 2, consigne: "autre" }), params("3"));
    expect([r.status, await r.json(), r.headers.get("cache-control")]).toEqual([202, { lancee: true }, "no-store"]);
    expect(porte.appels).toEqual([{ methode: "POST", chemin: "/routines/3/lancer", corps: {} }]);
    porte.appels.length = 0;
    for (const id of ["0", "03", "x", "99999999999"]) expect((await lancer(ecrit("POST", `/api/clone/routines/${id}/lancer`), params(id))).status, id).toBe(404);
    expect((await lancer(ecrit("POST", "/api/clone/routines/3/lancer", undefined, "https://ailleurs.test"), params("3"))).status).toBe(403);
    etat.titulaire = null;
    expect((await lancer(ecrit("POST", "/api/clone/routines/3/lancer"), params("3"))).status).toBe(401);
    expect(porte.appels).toEqual([]);
    etat.titulaire = "t_essai";
    const cas: [number, Record<string, string>, number, string][] = [
      [409, { erreur: "clone indisponible : pause", champ: "etat" }, 409, TC.erreurGenerale],
      [409, { erreur: "agent indisponible", champ: "agent" }, 409, TC.routine.agentIndisponible],
      [404, { erreur: "routine introuvable", champ: "id" }, 404, TC.erreurGenerale],
      [500, { erreur: "x" }, 503, TC.erreurGenerale],
    ];
    // Déjà lancée (un autre onglet) : ce que le titulaire demandait.
    porte.statut = 409;
    porte.reponse = { erreur: "routine déjà lancée", champ: "id" };
    const deja = await lancer(ecrit("POST", "/api/clone/routines/3/lancer"), params("3"));
    expect([deja.status, await deja.json()]).toEqual([202, { lancee: true }]);
    for (const [statut, reponse, attendu, texte] of cas) {
      porte.statut = statut;
      porte.reponse = reponse;
      const x = await lancer(ecrit("POST", "/api/clone/routines/3/lancer"), params("3"));
      expect([x.status, ((await x.json()) as { erreur: string }).erreur], reponse.erreur).toEqual([attendu, texte]);
    }
  });

  it("les refus de la porte en mots, jamais les siens", async () => {
    const cas: [number, Record<string, string>, number, string][] = [
      [409, { erreur: "trop de routines", champ: "routines" }, 409, TC.routine.pleines],
      [409, { erreur: "agent indisponible", champ: "agent" }, 409, TC.routine.agentIndisponible],
      [404, { erreur: "agent introuvable", champ: "agent" }, 404, TC.routine.agentIndisponible],
      [404, { erreur: "routine introuvable", champ: "id" }, 404, TC.erreurGenerale],
      [400, { erreur: "texte invalide : un secret n'est jamais retenu", champ: "consigne" }, 400, TC.erreurSecret],
      [400, { erreur: "frequence invalide", champ: "frequence" }, 400, TC.routine.datePassee],
      [400, { erreur: "consigne trop longue", champ: "consigne" }, 400, TC.erreurChamps],
      [429, { erreur: "trop" }, 429, TC.erreurTropDeDemandes],
      [500, { erreur: "x" }, 503, TC.erreurGenerale],
    ];
    for (const [statut, reponse, attendu, texte] of cas) {
      porte.statut = statut;
      porte.reponse = reponse;
      const r = await modifier(ecrit("PUT", "/api/clone/routines/3", { active: true }), params("3"));
      expect([r.status, ((await r.json()) as { erreur: string }).erreur], reponse.erreur).toEqual([attendu, texte]);
    }
    // Une routine rendue illisible par la porte n'est pas transmise.
    porte.statut = 200;
    porte.reponse = { id: 3 };
    expect((await creer(ecrit("POST", "/api/clone/routines", { agent: 1, consigne: "x", frequence: { jour: "09:00" } }))).status).toBe(502);
  });
});

describe("« Voir » vers « Fait »", () => {
  it("mène à « Fait » quand la dernière tâche y a des lignes, jamais pour une routine qui attend dans À valider", async () => {
    const { versFait } = await import("@/lib/clone-routines");
    const taches = new Set(["t-1"]);
    expect(versFait({ etat: "faite", tache: "t-1" }, taches)).toBe(true);
    // Une panne ou un arrêt après des actions parties : ce qui est parti se voit.
    expect(versFait({ etat: "panne", tache: "t-1" }, taches)).toBe(true);
    expect(versFait({ etat: "arretee", tache: "t-1" }, taches)).toBe(true);
    // À valider : « Voir » y mène, comme la planche, même si « Fait » a déjà des lignes de la tâche.
    expect(versFait({ etat: "a_valider", tache: "t-1" }, taches)).toBe(false);
    expect(versFait({ etat: "faite", tache: "t-2" }, taches)).toBe(false);
    expect(versFait({ etat: "faite", tache: null }, taches)).toBe(false);
    expect(versFait({ etat: "faite", tache: "t-1" }, new Set())).toBe(false);
  });
});

describe("relue par l'écran", () => {
  it("la routine rendue par la console garde son état et sa réponse à la seconde lecture", async () => {
    const { routineVue, routinesVues } = await import("@/lib/clone-routines");
    const r = routineDe(brute)!;
    expect(routineVue(JSON.parse(JSON.stringify(r)))).toEqual(r);
    expect(routinesVues([r, { ...r }, { id: 9 }])).toEqual([r]);
    expect(routinesVues({})).toEqual([]);
  });
});

describe("le titre retiré avec une autre consigne", () => {
  it("titre: null seulement en modification et avec une consigne ; jamais un titre écrit", () => {
    expect(ecritureRoutineDe({ consigne: "Autre", titre: null }, false)).toEqual({ consigne: "Autre", titre: null });
    expect(ecritureRoutineDe({ titre: null }, false)).toBeNull();
    expect(ecritureRoutineDe({ consigne: "Autre", titre: "Faux" }, false)).toBeNull();
    expect(ecritureRoutineDe({ agent: 1, consigne: "x", frequence: { jour: "09:00" }, titre: null }, true)).toBeNull();
  });
});

describe("ce que la fenêtre envoie", () => {
  const P = "Europe/Paris";
  /** Le jeudi 3 décembre 2026, 10 h à Paris. */
  const MAINT = Date.parse("2026-12-03T09:00:00Z");
  const base = routineDe({ ...brute, agent: 2, titre: "Point du lundi", consigne: "Fais le point", frequence: { semaine: [1], heure: "08:00" }, dernier_etat: null })!;
  const rien = { agent: false, quand: false };

  it("une modification n'envoie que ce que le titulaire a touché et changé", async () => {
    const { depart, ecritureDeLaFenetre } = await import("@/app/clone/(logiciel)/journal/fenetre-routine");
    // La liste des agents pas encore lue : l'agent reste celui de la routine.
    const b = depart(base, null, [], P, MAINT);
    expect(b.agent).toBe(2);
    expect(ecritureDeLaFenetre(base, b, rien, P, MAINT)).toBeNull();
    // Une autre consigne retire le titre ; l'heure touchée part seule si elle change.
    expect(ecritureDeLaFenetre(base, { ...b, consigne: "Range les factures" }, rien, P, MAINT)).toEqual({ consigne: "Range les factures", titre: null });
    expect(ecritureDeLaFenetre(base, { ...b, heure: "08:00" }, { agent: false, quand: true }, P, MAINT)).toBeNull();
    expect(ecritureDeLaFenetre(base, { ...b, heure: "09:30" }, { agent: false, quand: true }, P, MAINT)).toEqual({ frequence: { semaine: [1], heure: "09:30" } });
    expect(ecritureDeLaFenetre(base, { ...b, agent: 1 }, { agent: true, quand: false }, P, MAINT)).toEqual({ agent: 1 });
  });

  it("le relais part quand il change ; jamais avec une routine du clone", async () => {
    const { depart, ecritureDeLaFenetre } = await import("@/app/clone/(logiciel)/journal/fenetre-routine");
    const b = depart(base, null, [], P, MAINT);
    expect(b.relais).toBe(false);
    expect(ecritureDeLaFenetre(base, { ...b, relais: true }, rien, P, MAINT)).toEqual({ relais: true });
    const relayee = { ...base, relais: true };
    expect(ecritureDeLaFenetre(relayee, depart(relayee, null, [], P, MAINT), rien, P, MAINT)).toBeNull();
    expect(ecritureDeLaFenetre(relayee, { ...depart(relayee, null, [], P, MAINT), agent: 1 }, { agent: true, quand: false }, P, MAINT)).toEqual({ agent: 1, relais: false });
    const neuve = { ...depart(null, null, [], P, MAINT), consigne: "Relance", relais: true };
    expect(ecritureDeLaFenetre(null, neuve, rien, P, MAINT)).not.toHaveProperty("relais");
    expect(ecritureDeLaFenetre(null, { ...neuve, agent: 2 }, rien, P, MAINT)).toMatchObject({ agent: 2, relais: true });
    expect(ecritureRoutineDe({ relais: false }, false)).toEqual({ relais: false });
    expect(ecritureRoutineDe({ relais: "oui" }, false)).toBeNull();
  });

  it("une fois lointaine gardée telle quelle ; une routine arrêtée repart à l'enregistrement", async () => {
    const { depart, ecritureDeLaFenetre } = await import("@/app/clone/(logiciel)/journal/fenetre-routine");
    const loin = { ...base, frequence: { une_fois: Date.parse("2027-01-20T13:00:00Z") } };
    const b = depart(loin, null, [], P, MAINT);
    expect([b.dans, b.heure]).toEqual([48, "14:00"]);
    expect(ecritureDeLaFenetre(loin, { ...b, consigne: "Autre" }, rien, P, MAINT)).toEqual({ consigne: "Autre", titre: null });
    // Touchée sans changer : la même date relue, rien ne part.
    expect(ecritureDeLaFenetre(loin, b, { agent: false, quand: true }, P, MAINT)).toBeNull();
    const enPause = { ...base, active: false };
    expect(ecritureDeLaFenetre(enPause, depart(enPause, null, [], P, MAINT), rien, P, MAINT)).toEqual({ active: true });
  });

  it("une création : l'agent du filtre s'il est connu, sinon le clone", async () => {
    const { depart, ecritureDeLaFenetre } = await import("@/app/clone/(logiciel)/journal/fenetre-routine");
    expect(depart(null, 7, [], P, MAINT).agent).toBe(1);
    const b = { ...depart(null, null, [], P, MAINT), consigne: " Relance " };
    expect(ecritureDeLaFenetre(null, b, rien, P, MAINT)).toEqual({ agent: 1, consigne: "Relance", frequence: { semaine: [1], heure: "09:00" } });
    expect(ecritureDeLaFenetre(null, { ...b, type: "une", dans: 1, heure: "14:00" }, rien, P, MAINT)).toMatchObject({ frequence: { une_fois: Date.parse("2026-12-04T13:00:00Z") } });
  });
});

describe("les routines arrêtées, à l'enregistrement", () => {
  const P = "Europe/Paris";
  const MAINT = Date.parse("2026-12-03T09:00:00Z");
  const rien = { agent: false, quand: false };
  it("une fois passée : la date montrée (demain) part avec la reprise", async () => {
    const { depart, ecritureDeLaFenetre } = await import("@/app/clone/(logiciel)/journal/fenetre-routine");
    const finie = routineDe({ ...brute, active: false, frequence: { une_fois: Date.parse("2026-12-01T13:00:00Z") }, dernier_etat: "faite" })!;
    const b = depart(finie, null, [], P, MAINT);
    expect([b.dans, b.heure]).toEqual([1, "14:00"]);
    expect(ecritureDeLaFenetre(finie, b, rien, P, MAINT)).toEqual({ frequence: { une_fois: Date.parse("2026-12-04T13:00:00Z") }, active: true });
  });
});

describe("une fois passée le jour même", () => {
  it("la reprise part demain, à la même heure", async () => {
    const { depart, ecritureDeLaFenetre } = await import("@/app/clone/(logiciel)/journal/fenetre-routine");
    const MAINT = Date.parse("2026-12-03T09:00:00Z");
    const ce_matin = routineDe({ ...brute, active: false, frequence: { une_fois: Date.parse("2026-12-03T08:00:00Z") }, dernier_etat: "faite" })!;
    const b = depart(ce_matin, null, [], "Europe/Paris", MAINT);
    expect(ecritureDeLaFenetre(ce_matin, b, { agent: false, quand: false }, "Europe/Paris", MAINT)).toEqual({ frequence: { une_fois: Date.parse("2026-12-04T08:00:00Z") }, active: true });
  });
});
