import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { GET as lire } from "@/app/api/clone/journal/taches/route";
import { oublierSessions } from "@/lib/clone";
import {
  applicationVue,
  apresRelecture,
  apresSuite,
  bornePage,
  causeDeTache,
  confidentialiteEnMots,
  etapeEnMots,
  etatEnMots,
  filDe,
  lienApplication,
  ligneDeLAction,
  type LigneTache,
  ouvrirDeTache,
  pageJournalDe,
  titreEnMots,
} from "@/lib/clone-journal";
import { TC } from "@/lib/textes-clone";

// Le Journal par tâche (lot J3) : la page du clone relue champ par champ, les mots de chaque ligne (titre, état, étapes,
// cause, confidentialité), ce que l'écran garde d'une relecture à l'autre, et la route qui lit une page au nom du titulaire.
// La porte est simulée.

const etat = vi.hoisted(() => ({ titulaire: "t_essai" as string | null }));
vi.mock("@/lib/clone-session", () => ({
  titulaireDe: async () => (etat.titulaire ? { utilisateur: "u1", lien: { titulaire: etat.titulaire, zone: "europe" } } : null),
}));

const porte = { appels: [] as { methode: string; chemin: string }[], statut: 200, reponse: {} as unknown };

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
      porte.appels.push({ methode: init.method ?? "GET", chemin: u.pathname + u.search });
      return Response.json(porte.reponse, { status: porte.statut });
    }),
  );
});
afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

const P = TC.journalPropose;
const H = (heure: string) => `2026-12-31T${heure}:00.000Z`;
const LE = H("09:41");

/** Une ligne telle que le clone la rend. */
const brute = (plus: Record<string, unknown> = {}) => ({
  id: "t-1",
  agent: 1,
  titre: { genre: "demande", texte: "Trier les devis" },
  applications: ["gmail"],
  etat: null,
  debut: LE,
  le: LE,
  etapes: [],
  confidentialite: { exterieur: false, masques: 0 },
  envois: [],
  ...plus,
});
const pageBrute = (lignes: unknown[], plus: Record<string, unknown> = {}) => ({ jours: [{ jour: "2026-12-31", lignes }], suite: null, agents: {}, ...plus });
/** Une ligne relue. */
const ligne = (plus: Record<string, unknown> = {}): LigneTache => {
  const l = pageJournalDe(pageBrute([brute(plus)]))?.lignes[0];
  if (!l) throw new Error("ligne illisible");
  return l;
};
const etape = (plus: Record<string, unknown> = {}) => ({ cle: "envoyer_mail", issue: "fait", n: 1, le: LE, ...plus });

describe("la page du Journal relue", () => {
  it("n'est une page que si elle a ses journées", () => {
    for (const v of [null, [], "x", 3, {}, { jours: "x" }, { jours: {} }]) expect(pageJournalDe(v), JSON.stringify(v)).toBeNull();
    expect(pageJournalDe({ jours: [] })).toEqual({ enCours: [], lignes: [], suite: null, agents: {} });
  });

  it("garde chaque champ connu, et rien d'autre", () => {
    const p = pageJournalDe(
      pageBrute(
        [
          brute({
            etat: "echec",
            raison: { cle: "sans_reponse", regle: "r-1" },
            echange: 12,
            secret: "x",
            etapes: [etape({ service: "gmail", donnees: { a: { adresse: "lea@exemple.ch", nom: "Léa Roux" }, sujet: "Devis", pieces: 2 }, episode: 7, exterieur: true })],
            confidentialite: { exterieur: true, masques: 3, detail: "x" },
            envois: [{ episode: 7, part: H("09:42"), autre: 1 }],
          }),
        ],
        { suite: 1_700_000_000_000, agents: { 1: { prenom: "Nilo", image: "Nilo" }, 4: null, 5: { prenom: "Nora", image: "importee" }, x: { prenom: "?" } } },
      ),
    );
    expect(p).toEqual({
      enCours: [],
      lignes: [
        {
          id: "t-1",
          agent: 1,
          titre: { genre: "demande", texte: "Trier les devis" },
          applications: ["gmail"],
          etat: "echec",
          raison: "sans_reponse",
          le: LE,
          etapes: [{ cle: "envoyer_mail", issue: "fait", n: 1, le: LE, service: "gmail", a: "Léa Roux", episode: 7 }],
          confidentialite: { exterieur: true, masques: 3 },
          envois: [{ episode: 7, part: H("09:42") }],
        },
      ],
      suite: 1_700_000_000_000,
      agents: { 1: { prenom: "Nilo", mascotte: "Nilo" }, 4: null, 5: { prenom: "Nora", mascotte: null } },
    });
  });

  it("écarte une ligne ou une étape mal formée, et ne garde chaque ligne qu'une fois", () => {
    const p = pageJournalDe({
      en_cours: [brute({ id: "t-2", cours: "attend", attend: "validation" }), brute({ id: "t-3", cours: "marche", attend: "validation" })],
      jours: [
        { jour: "2026-12-31", lignes: [brute(), brute(), brute({ id: "a/1" }), brute({ id: "t-4", agent: 0 }), brute({ id: "t-5", le: "hier" }), brute({ id: "t-2" }), "x", null] },
        { jour: "2026-12-30", lignes: [brute({ id: "tri:2026-12-30:matin:1", etat: "inconnu", applications: ["gmail", "gmail", "A B", 3], etapes: [etape(), etape({ issue: "?" }), etape({ cle: "a b" }), etape({ le: "x" }), "x"] })] },
        "x",
      ],
      suite: "x",
    });
    expect(p?.enCours.map((l) => [l.id, l.cours, l.attend])).toEqual([
      ["t-2", "attend", "validation"],
      ["t-3", "marche", undefined],
    ]);
    expect(p?.lignes.map((l) => l.id)).toEqual(["t-1", "tri:2026-12-30:matin:1"]);
    expect(p?.lignes[1]).toMatchObject({ etat: null, applications: ["gmail"], etapes: [{ cle: "envoyer_mail", issue: "fait", n: 1, le: LE }] });
    expect(p?.suite).toBeNull();
  });

  it("met un texte sur une ligne, sans caractère invisible, et le coupe", () => {
    expect(ligne({ titre: { genre: "demande", texte: "Trier\nles\u200B devis" } }).titre).toEqual({ genre: "demande", texte: "Trier les devis" });
    const t = ligne({ titre: { genre: "demande", texte: "x".repeat(900) } }).titre;
    expect(t.genre === "demande" && t.texte.length).toBe(300);
  });
});

describe("les mots d'une ligne", () => {
  it("le titre : la demande, la routine, le passage de tri, le mail, la mission", () => {
    expect(titreEnMots(ligne().titre)).toBe("Trier les devis");
    expect(titreEnMots(ligne({ titre: { genre: "routine", titre: "Point du lundi" } }).titre)).toBe("Point du lundi");
    expect(titreEnMots(ligne({ titre: { genre: "tri", moment: "matin" } }).titre)).toBe(P.tri.matin);
    expect(titreEnMots(ligne({ titre: { genre: "mail", de: { adresse: "lea@exemple.ch", nom: "Léa Roux" }, sujet: "Devis" } }).titre)).toBe(TC.causes.mail("Léa Roux", "Devis"));
    expect(titreEnMots(ligne({ titre: { genre: "mail", de: { adresse: "lea@exemple.ch" } } }).titre)).toBe(TC.causes.mail("lea@exemple.ch", ""));
    expect(titreEnMots(ligne({ titre: { genre: "mail" } }).titre)).toBe(TC.causes.mailRecu);
    expect(titreEnMots(ligne({ titre: { genre: "mission" } }).titre)).toBe(TC.causes.mission);
    for (const titre of [null, "x", { genre: "tri", moment: "midi" }, { genre: "demande", texte: " " }, { genre: "autre" }]) expect(titreEnMots(ligne({ titre }).titre), JSON.stringify(titre)).toBe(P.sansTitre);
  });

  it("l'état : un mot et son ton quand ce n'est pas une réussite", () => {
    expect(etatEnMots(null)).toBeNull();
    expect(etatEnMots("echec")).toEqual({ mot: TC.resultats.echec, ton: "rouge" });
    expect(etatEnMots("bloque")).toEqual({ mot: TC.resultats.refuser, ton: "rouge" });
    expect(etatEnMots("refuse")).toEqual({ mot: TC.resultats.refuse, ton: "rouge" });
    expect(etatEnMots("verifier")).toEqual({ mot: TC.resultats.incertain, ton: "encre" });
    expect(etatEnMots("arretee")).toEqual({ mot: TC.journalArretee, ton: "gris" });
    expect(etatEnMots("expire")).toEqual({ mot: TC.resultats.expire, ton: "gris" });
    expect(etatEnMots("annule")).toEqual({ mot: TC.resultats.annule, ton: "gris" });
  });

  it("une étape aboutie se dit au passé, avec la personne ou le titre, ou leur nombre", () => {
    const e = (plus: Record<string, unknown>) => ligne({ etapes: [etape(plus)] }).etapes[0];
    expect(etapeEnMots(e({ donnees: { a: { nom: "Léa Roux" } } }))).toBe("Mail envoyé à Léa Roux");
    expect(etapeEnMots(e({}))).toBe("Mail envoyé");
    expect(etapeEnMots(e({ n: 3, issue: "valide_lot" }))).toBe("3 mails envoyés");
    expect(etapeEnMots(e({ cle: "archiver_mail", donnees: { de: { adresse: "lea@exemple.ch" } } }))).toBe("Mail de lea@exemple.ch archivé");
    expect(etapeEnMots(e({ cle: "etiqueter_mail", n: 12 }))).toBe("12 mails étiquetés");
    expect(etapeEnMots(e({ cle: "creer_evenement", issue: "valide", donnees: { titre: "Point" } }))).toBe(P.etapes.creer_evenement("Point", 1));
    expect(etapeEnMots(e({ cle: "modifier_evenement", issue: "retouche" }))).toBe("Événement modifié");
    expect(etapeEnMots(e({ cle: "repondre_invitation", donnees: { titre: "Point", reponse: "declined" } }))).toBe(P.etapes.repondre_invitation("Point", 1));
    expect(etapeEnMots(e({ cle: "lire_mail", issue: "lu", n: 12 }))).toBe("12 mails lus");
    expect(etapeEnMots(e({ cle: "lire_mail", issue: "lu" }))).toBe("1 mail lu");
    expect(etapeEnMots(e({ cle: "confier", issue: "delegue", agent: 4 }), { prenom: (id) => (id === 4 ? "Nora" : null) })).toBe("Tâche confiée à Nora");
    expect(etapeEnMots(e({ cle: "confier", issue: "delegue", agent: 4 }))).toBe("Tâche confiée");
  });

  it("une étape qui n'a pas abouti : l'action, puis son issue", () => {
    const e = (plus: Record<string, unknown>) => ligne({ etapes: [etape(plus)] }).etapes[0];
    const mot = (m: string) => m.toLocaleLowerCase("fr-FR");
    expect(etapeEnMots(e({ issue: "refuse", donnees: { a: { nom: "Léa Roux" } } }))).toBe(P.etapeIssue(TC.actions.ecrire("Léa Roux"), mot(TC.resultats.refuse)));
    expect(etapeEnMots(e({ issue: "propose" }))).toBe(P.etapeIssue(TC.actions.autre, mot(TC.aValider)));
    expect(etapeEnMots(e({ cle: "archiver_mail", issue: "echec", n: 3 }))).toBe(P.etapeIssuePlusieurs(TC.actions.archiver, mot(TC.resultats.echec), 3));
    expect(etapeEnMots(e({ cle: "modifier_evenement", issue: "verifier", donnees: { titre: "Point" } }))).toBe(P.etapeIssue(TC.actions.modifier("Point"), mot(TC.resultats.incertain)));
    expect(etapeEnMots(e({ cle: "repondre_invitation", issue: "expire", donnees: { titre: "Point", reponse: "declined" } }))).toBe(P.etapeIssue(TC.actions.repondreInvitation.declined("Point"), mot(TC.resultats.expire)));
    expect(etapeEnMots(e({ cle: "repondre_invitation", issue: "bloque", donnees: { reponse: "toString" } }))).toBe(P.etapeIssue(TC.actions.autre, mot(TC.resultats.refuser)));
  });

  it("un geste d'une application se dit par elle ; sans application, ou sans phrase, l'étape se tait", () => {
    const e = (plus: Record<string, unknown>) => ligne({ etapes: [etape(plus)] }).etapes[0];
    expect(etapeEnMots(e({ cle: "tiers:creer_fiche", service: "c-carnet" }), { noms: { "c-carnet": "Mon carnet" } })).toBe("Action dans Mon carnet");
    expect(etapeEnMots(e({ cle: "geste:classer", service: "k-carnet", n: 4 }))).toBe("4 actions dans Carnet");
    expect(etapeEnMots(e({ cle: "geste:classer", service: "k-carnet", issue: "echec" }))).toBe(P.etapeIssue("Action dans Carnet", TC.resultats.echec.toLocaleLowerCase("fr-FR")));
    expect(etapeEnMots(e({ cle: "geste:classer" }))).toBeNull();
    expect(etapeEnMots(e({ cle: "geste:classer", service: "conversation" }))).toBeNull();
    expect(etapeEnMots(e({ cle: "workflow" }))).toBeNull();
    expect(etapeEnMots(e({ cle: "workflow:absent_du_catalogue" }))).toBeNull();
  });

  it("la cause d'un échec ou d'un « À vérifier », par l'application de l'étape en cause", () => {
    const enCause = [etape({ service: "outlook" }), etape({ issue: "echec", service: "gmail", raison: { cle: "sans_reponse" } })];
    expect(causeDeTache(ligne({ etat: "echec", raison: { cle: "sans_reponse" }, etapes: enCause }))).toBe("Gmail n’a pas répondu");
    expect(causeDeTache(ligne({ etat: "verifier", raison: { cle: "sans_reponse" }, etapes: enCause }))).toBe(P.causes.sans_reponse_a_verifier("Gmail"));
    expect(causeDeTache(ligne({ etat: "echec", raison: { cle: "sans_reponse" } }))).toBe(P.causes.sans_reponse(""));
    expect(causeDeTache(ligne({ etat: "echec", raison: { cle: "erreur_application" }, etapes: [etape({ service: "c-carnet", raison: { cle: "erreur_application" } })] }), { "c-carnet": "Mon carnet" })).toBe("Mon carnet a refusé");
    expect(causeDeTache(ligne({ etat: "echec", raison: { cle: "limite_jour" } }))).toBe(P.causes.limite_jour);
    // Une cause sans phrase, une clé qui n'en est pas une, un état qui n'a pas de cause, une ligne sans cause : rien.
    for (const raison of ["inconnue", "sans_reponse_a_verifier", "toString", "constructor"]) expect(causeDeTache(ligne({ etat: "echec", raison: { cle: raison } })), raison).toBeNull();
    expect(causeDeTache(ligne({ etat: "bloque", raison: { cle: "sans_reponse" } }))).toBeNull();
    expect(causeDeTache(ligne({ raison: { cle: "sans_reponse" } }))).toBeNull();
    expect(causeDeTache(ligne({ etat: "echec" }))).toBeNull();
  });

  it("« Ouvrir » : pour un « À vérifier » seul, vers l'accueil d'une application que la console sait ouvrir", () => {
    const avec = (service: string, etatLigne = "verifier") => ligne({ etat: etatLigne, raison: { cle: "sans_reponse" }, etapes: [etape({ issue: "verifier", service, raison: { cle: "sans_reponse" } })] });
    expect(ouvrirDeTache(avec("gmail"))).toBe("https://mail.google.com/mail/");
    expect(ouvrirDeTache(avec("google_agenda"))).toBe("https://www.google.com/calendar/");
    expect(ouvrirDeTache(avec("outlook"))).toBeNull();
    expect(ouvrirDeTache(avec("c-carnet"))).toBeNull();
    expect(ouvrirDeTache(avec("gmail", "echec"))).toBeNull();
    expect(ouvrirDeTache(ligne({ etat: "verifier" }))).toBeNull();
    expect(lienApplication(undefined)).toBeNull();
    expect(lienApplication("toString")).toBeNull();
  });

  it("la ligne de confidentialité : restée chez MEGGA, ou vue par un partenaire, avec ce qui a été masqué ; rien tant que la tâche vit", () => {
    expect(confidentialiteEnMots(ligne())).toBe("Restée chez MEGGA");
    expect(confidentialiteEnMots(ligne({ confidentialite: { exterieur: false, masques: 4 } }))).toBe("Restée chez MEGGA");
    expect(confidentialiteEnMots(ligne({ confidentialite: { exterieur: true, masques: 0 } }))).toBe("Vue par un partenaire IA externe");
    expect(confidentialiteEnMots(ligne({ confidentialite: { exterieur: true, masques: 1 } }))).toBe("Vue par un partenaire IA externe, 1 élément masqué");
    expect(confidentialiteEnMots(ligne({ confidentialite: { exterieur: true, masques: 3 } }))).toBe("Vue par un partenaire IA externe, 3 éléments masqués");
    expect(confidentialiteEnMots(ligne({ confidentialite: { exterieur: "oui", masques: -2 } }))).toBe("Restée chez MEGGA");
    expect(confidentialiteEnMots(ligne({ confidentialite: null }))).toBe("Restée chez MEGGA");
    expect(confidentialiteEnMots(ligne({ cours: "attend", attend: "question", confidentialite: { exterieur: true, masques: 2 } }))).toBeNull();
  });

  it("une application : son nom, et son logo quand il a une copie chez nous", () => {
    expect(applicationVue("gmail")).toEqual({ nom: "Gmail", logo: "/logos/gmail.svg" });
    expect(applicationVue("google_agenda")?.nom).toBe(TC.services.google_agenda);
    expect(applicationVue("k-carnet")).toEqual({ nom: "Carnet", logo: "/logos/carnet.svg" });
    expect(applicationVue("c-mon_outil")?.nom).toBe("Mon Outil");
    expect(applicationVue("c-mon-outil")).toEqual({ nom: "Mon Outil", logo: null });
    expect(applicationVue("c-carnet", { "c-carnet": "Mon carnet" })?.nom).toBe("Mon carnet");
    for (const id of ["conversation", "demo", "A B", "", "x".repeat(101)]) expect(applicationVue(id), id).toBeNull();
  });
});

describe("ce que l'écran garde", () => {
  const l = (id: string, heure: string, plus: Record<string, unknown> = {}) => brute({ id, le: H(heure), ...plus });
  const p = (lignes: unknown[], suite: number | null = null) => {
    const page = pageJournalDe(pageBrute(lignes, { suite }));
    if (!page) throw new Error("page illisible");
    return page;
  };
  const ids = (f: { tete: LigneTache[]; fond: LigneTache[] }) => [f.tete.map((x) => x.id), f.fond.map((x) => x.id)];

  it("la page suivante s'ajoute en bas, chaque ligne une fois", () => {
    const f = apresSuite(filDe(p([l("a", "12:00"), l("b", "11:00")], 500)), p([l("b", "11:00"), l("c", "10:00")], 300));
    expect(ids(f)).toEqual([["a", "b"], ["c"]]);
    expect(f.suite).toBe(300);
    expect(apresSuite(f, p([l("d", "09:00")])).suite).toBeNull();
  });

  it("la première page relue : ce qui est plus bas reste, la suite reprend où elle en était", () => {
    const lu = apresSuite(filDe(p([l("a", "12:00"), l("b", "11:00")], 500)), p([l("c", "10:00")], 300));
    const f = apresRelecture(lu, p([l("n", "13:00"), l("a", "12:00", { etat: "echec" })], 600));
    expect(ids(f)).toEqual([["n", "a"], ["b", "c"]]);
    expect(f.tete[1].etat).toBe("echec");
    expect(f.suite).toBe(300);
    // Rien n'avait été lu plus bas : la suite est celle de la page relue.
    expect(apresRelecture(filDe(p([l("a", "12:00"), l("b", "11:00")], 500)), p([l("n", "13:00"), l("a", "12:00")], 600)).suite).toBe(600);
  });

  it("une ligne absente de ce que la page relue couvre s'en va", () => {
    expect(ids(apresRelecture(filDe(p([l("a", "12:00"), l("b", "11:00")])), p([l("b", "11:00")])))).toEqual([["b"], []]);
    // Entre deux lignes de la page relue : partie. Plus ancienne que sa dernière ligne : gardée.
    expect(ids(apresRelecture(filDe(p([l("a", "12:00"), l("b", "11:00"), l("c", "10:00")], 500)), p([l("a", "12:00"), l("x", "10:30")], 600)))).toEqual([["a", "x"], ["c"]]);
    // La page relue va jusqu'au bout : rien d'autre ne reste.
    expect(ids(apresRelecture(apresSuite(filDe(p([l("a", "12:00")], 500)), p([l("c", "10:00")], 300)), p([l("a", "12:00")])))).toEqual([["a"], []]);
  });

  it("la ligne d'une action : par un mail encore dans sa fenêtre, ou par une étape seule", () => {
    const lignes = p([l("a", "12:00", { envois: [{ episode: 7, part: H("12:01") }] }), l("b", "11:00", { etapes: [etape({ episode: 9 }), etape({ n: 3 })] })]).lignes;
    expect(ligneDeLAction(lignes, 7)).toBe("a");
    expect(ligneDeLAction(lignes, 9)).toBe("b");
    expect(ligneDeLAction(lignes, 3)).toBeNull();
  });
});

describe("la route d'une page du Journal", () => {
  const lu = (requete = "") => new Request(`https://app.megga.ai/api/clone/journal/taches${requete}`);

  it("lit la première page au nom du titulaire, la relit champ par champ, sans cache", async () => {
    porte.reponse = pageBrute([brute({ secret: "x" })], { suite: 500, autre: 1 });
    const r = await lire(lu());
    expect(r.status).toBe(200);
    expect(r.headers.get("cache-control")).toBe("no-store");
    expect(await r.json()).toEqual(pageJournalDe(pageBrute([brute()], { suite: 500 })));
    expect(porte.appels).toEqual([{ methode: "GET", chemin: "/journal/taches" }]);
  });

  it("passe « avant » et « agent », des entiers positifs", async () => {
    porte.reponse = pageBrute([]);
    expect((await lire(lu("?avant=1700000000000&agent=4"))).status).toBe(200);
    expect((await lire(lu("?agent=4"))).status).toBe(200);
    expect(porte.appels.map((a) => a.chemin)).toEqual(["/journal/taches?avant=1700000000000&agent=4", "/journal/taches?agent=4"]);
  });

  it("refuse une borne mal formée, sans rien demander au clone", async () => {
    for (const q of ["?avant=abc", "?avant=0", "?avant=-5", "?avant=1.5", "?avant=1e3", "?avant=", "?avant=99999999999999999", "?agent=0", "?agent=1000000001", "?avant=5&agent=x"]) {
      const r = await lire(lu(q));
      expect(r.status, q).toBe(400);
      expect(await r.json(), q).toEqual({ erreur: TC.erreurChamps });
      expect(r.headers.get("cache-control"), q).toBe("no-store");
    }
    expect(porte.appels).toEqual([]);
    expect(bornePage(null, 10)).toBeNull();
    expect(bornePage("10", 10)).toBe(10);
    expect(bornePage("11", 10)).toBe(false);
    expect(bornePage(" 5", 10)).toBe(false);
  });

  it("sans titulaire : 401 ; une panne du clone, ou une réponse qui n'est pas une page : 503, sans rien dire d'elle", async () => {
    const journal = vi.spyOn(console, "error").mockImplementation(() => {});
    porte.statut = 500;
    porte.reponse = { erreur: "détail interne" };
    const panne = await lire(lu());
    expect(panne.status).toBe(503);
    expect(await panne.json()).toEqual({ erreur: TC.erreurGenerale });
    expect(panne.headers.get("cache-control")).toBe("no-store");
    porte.statut = 200;
    porte.reponse = { lignes: [] };
    expect((await lire(lu())).status).toBe(503);
    expect(journal.mock.calls.map((c) => c[0])).toEqual(["journal par tâche du clone :", "journal par tâche du clone :"]);
    etat.titulaire = null;
    expect((await lire(lu())).status).toBe(401);
  });
});
