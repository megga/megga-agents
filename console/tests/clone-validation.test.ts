import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { GET as lireFile, POST as file } from "@/app/api/clone/a-valider/route";
import { oublierSessions } from "@/lib/clone";
import { type Apercu, causeEnMots, phrase, plage, verbe } from "@/lib/clone-validation";
import { TC } from "@/lib/textes-clone";

// La file « À valider » et le journal (lot C4.1) : des routes qui parlent à la porte au nom du titulaire seul, depuis la
// console seule, avec des gestes connus ; la phrase de chaque action. La porte est simulée.

const etat = vi.hoisted(() => ({ titulaire: "t_essai" as string | null }));
vi.mock("@/lib/clone-session", () => ({
  titulaireDe: async () => (etat.titulaire ? { utilisateur: "u1", lien: { titulaire: etat.titulaire, zone: "europe" } } : null),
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

const lu = (chemin: string) => new Request(`https://app.megga.ai${chemin}`);
const ecrit = (corps: unknown, origine = "https://app.megga.ai") =>
  new Request("https://app.megga.ai/api/clone/a-valider", { method: "POST", headers: { "content-type": "application/json", origin: origine }, body: JSON.stringify(corps) });

describe("les routes de la file et du journal", () => {
  it("au titulaire de la session seul, et une écriture seulement depuis la console", async () => {
    etat.titulaire = null;
    expect((await lireFile(lu("/api/clone/a-valider"))).status).toBe(401);
    expect((await file(ecrit({ geste: "oui", id: 1 }))).status).toBe(401);
    etat.titulaire = "t_essai";
    expect((await file(ecrit({ geste: "oui", id: 1 }, "https://pirate.example"))).status).toBe(403);
    expect(porte.appels).toEqual([]);
    // Seulement les champs de la carte : ni l'entrée brute, ni la raison.
    const brute = { id: 1, domaine: "mails", genre: "envoyer", outil: "envoyer_mail", entree: { corps: "x" }, raison: "r", apercu: { outil: "envoyer_mail" }, cause: null, motif: "reglage", lot: false, cree: "c", expire: "e" };
    porte.reponse = [brute];
    const attendu = { id: 1, domaine: "mails", genre: "envoyer", outil: "envoyer_mail", apercu: { outil: "envoyer_mail" }, cause: null, motif: "reglage", lot: false, cree: "c", expire: "e" };
    expect(await (await lireFile(lu("/api/clone/a-valider"))).json()).toEqual([attendu]);
    expect(porte.appels.map((a) => a.chemin)).toEqual(["/a-valider"]);
  });

  it("oui, modifier, non ; rien d'autre", async () => {
    porte.reponse = { etat: "valide", autre: "x" };
    expect(await (await file(ecrit({ geste: "oui", id: 3 }))).json()).toEqual({ etat: "valide" });
    await file(ecrit({ geste: "modifier", id: 4, corps: "Bonjour Julie" }));
    await file(ecrit({ geste: "non", id: 5 }));
    expect(porte.appels).toEqual([
      { methode: "POST", chemin: "/a-valider/3", corps: { decision: "oui" } },
      { methode: "POST", chemin: "/a-valider/4", corps: { decision: "modifier", corps: "Bonjour Julie" } },
      { methode: "POST", chemin: "/a-valider/5", corps: { decision: "non" } },
    ]);
    porte.appels.length = 0;
    for (const c of [{ geste: "valider", id: 1 }, { geste: "oui", id: 0 }, { geste: "oui", id: "1" }, { geste: "modifier", id: 1 }, { geste: "modifier", id: 1, corps: "  " }, null])
      expect((await file(ecrit(c))).status).toBe(400);
    expect(porte.appels).toEqual([]);
  });

  it("un refus de la porte dit seulement le genre du refus, jamais son texte", async () => {
    porte.statut = 400;
    for (const [erreur, attendu] of [
      ["proposition introuvable ou déjà traitée", TC.dejaTraitee],
      ["proposition déjà expirée", TC.expiree],
      ["clone coupé par MEGGA : rien ne part", TC.cloneCoupe],
      ["texte invalide : un secret n'est jamais retenu", TC.erreurSecret],
      ["seul le texte d'un message se modifie ici", TC.erreurGenerale],
      ["interdit par une règle du titulaire", TC.regleInterdit],
    ]) {
      porte.reponse = { erreur };
      expect(await (await file(ecrit({ geste: "oui", id: 1 }))).json()).toEqual({ erreur: attendu });
    }
    porte.statut = 500;
    expect((await file(ecrit({ geste: "oui", id: 1 }))).status).toBe(503);
  });

  it("le lot : les ids vus, un genre ; seulement le nombre fait et écarté en retour", async () => {
    porte.reponse = { valides: [1, 2], ecartes: [3] };
    const r = await file(ecrit({ geste: "lot", domaine: "mails", genre: "agir", ids: [1, 2, 3] }));
    expect(await r.json()).toEqual({ valides: 2, ecartes: 1 });
    expect(porte.appels).toEqual([{ methode: "POST", chemin: "/a-valider/lot", corps: { domaine: "mails", genre: "agir", ids: [1, 2, 3] } }]);
    porte.appels.length = 0;
    for (const c of [
      { geste: "lot", domaine: "mails", genre: "agir", ids: [] },
      { geste: "lot", domaine: "mails", ids: [1] },
      { geste: "lot", domaine: "mails", genre: "agir", ids: [1, "2"] },
      { geste: "lot", domaine: "x".repeat(41), genre: "agir", ids: [1] },
    ])
      expect((await file(ecrit(c))).status).toBe(400);
    expect(porte.appels).toEqual([]);
    // Pas encore sûr : un refus général.
    porte.statut = 400;
    porte.reponse = { erreur: "ce genre d'action n'est pas encore sûr" };
    expect(await (await file(ecrit({ geste: "lot", domaine: "mails", genre: "agir", ids: [1] }))).json()).toEqual({ erreur: TC.erreurGenerale });
  });
});

describe("l'action en mots", () => {
  const julie = { adresse: "julie@atelier.fr", nom: "Julie Martin" };
  const mail: Apercu = { outil: "envoyer_mail", a: julie, sujet: "Re: jeudi", corps: "Bonjour", reponseA: { de: julie, sujet: "jeudi" } };

  it("une phrase et un verbe pour chaque action", () => {
    expect(phrase(mail)).toBe("Répondre à Julie Martin");
    expect(phrase({ ...mail, reponseA: null, a: { adresse: "x@y.fr", nom: null } })).toBe("Écrire à x@y.fr");
    expect(phrase({ outil: "archiver_mail", mail: { de: { adresse: "info@lettre.fr", nom: "Lettre" }, sujet: "Novembre" } })).toBe("Archiver le mail de Lettre");
    expect(phrase({ outil: "archiver_mail", mail: null })).toBe(TC.actions.archiver);
    const evenement: Apercu = { outil: "creer_evenement", titre: "Point budget", debut: "2026-12-01T14:00", fin: "2026-12-01T15:30", avec: [] };
    expect(phrase(evenement)).toBe("Créer « Point budget »");
    expect(verbe(evenement)).toBe(TC.creerEvenement);
    expect(verbe({ ...evenement, avec: [julie] })).toBe(TC.inviter);
    expect(verbe(mail)).toBe(TC.envoyer);
    expect(plage("2026-12-01T14:00", "2026-12-01T15:30")).toBe("mar. 1 déc., 14 h à 15 h30");
    expect(plage("2026-12-01T14:00", "2026-12-02T09:00")).toBe("mar. 1 déc., 14 h à mer. 2 déc., 9 h");
  });

  it("la cause, sauf quand elle redit l'action", () => {
    expect(causeEnMots({ genre: "demande", texte: "Réponds à Julie" }, mail)).toBe("Votre demande : « Réponds à Julie »");
    expect(causeEnMots({ genre: "demande", texte: "x".repeat(300) }, mail)).toHaveLength("Votre demande : « ".length + 141 + " »".length);
    // Une réponse au mail qui l'a provoquée : la cause redirait l'expéditeur et le sujet.
    expect(causeEnMots({ genre: "mail", de: julie, sujet: "jeudi" }, mail)).toBeNull();
    expect(causeEnMots({ genre: "mail", de: { adresse: "paul@x.fr", nom: "Paul" }, sujet: "Devis" }, mail)).toBe("Mail de Paul : Devis");
    // Un autre mail de la même personne que celui auquel on répond : la cause reste.
    expect(causeEnMots({ genre: "mail", de: julie, sujet: "Facture" }, mail)).toBe("Mail de Julie Martin : Facture");
    const archive: Apercu = { outil: "archiver_mail", mail: { de: julie, sujet: "jeudi" } };
    expect(causeEnMots({ genre: "mail", de: julie, sujet: "jeudi" }, archive)).toBeNull();
    expect(causeEnMots({ genre: "mail" }, archive)).toBe(TC.causes.mailRecu);
    expect(causeEnMots(null, archive)).toBeNull();
  });
});
