import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { GET as lireFile, POST as file } from "@/app/api/clone/a-valider/route";
import { POST as lienCompte } from "@/app/api/clone/comptes/lien/route";
import { GET as lireJournal, POST as journal } from "@/app/api/clone/journal/route";
import { oublierSessions } from "@/lib/clone";
import { type Apercu, carte, causeEnMots, etatLigne, heuresRestantes, type LigneJournal, lienSur, phrase, plage, serviceDe, textePartie, texteParti, verbe } from "@/lib/clone-validation";
import { TC } from "@/lib/textes-clone";

// La file « À valider » et le journal (lot C4.1) : des routes qui parlent à la porte au nom du titulaire seul, depuis la
// console seule, avec des gestes connus ; la phrase de chaque action. La porte est simulée.

const etat = vi.hoisted(() => ({ titulaire: "t_essai" as string | null }));
// La connexion d'une boîte note son accord (lib/accords.ts) : la base n'est pas ouverte ici.
vi.mock("@/lib/base", () => ({ pret: async () => ({}) }));
vi.mock("@/lib/accords", () => ({ noterAccords: async () => undefined, retirerAccord: async () => undefined }));
vi.mock("@/lib/clone-session", () => ({
  titulaireDe: async () => (etat.titulaire ? { utilisateur: "u1", lien: { titulaire: etat.titulaire, zone: "europe" } } : null),
  preuvePlancher: async (t: { forte?: number }) => t.forte,
  facteursDuTitulaire: async () => ({ cle: true, code: false }),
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
    // Au plancher, la porte le dit (plancher) ; rien d'autre que vrai ne passe pour vrai.
    porte.reponse = [brute, { ...brute, id: 2, genre: "engager", plancher: true }, { ...brute, id: 3, plancher: "oui" }];
    const attendu = { id: 1, domaine: "mails", genre: "envoyer", outil: "envoyer_mail", apercu: { outil: "envoyer_mail" }, cause: null, motif: "reglage", lot: false, plancher: false, cree: "c", expire: "e" };
    expect(await (await lireFile(lu("/api/clone/a-valider"))).json()).toEqual([attendu, { ...attendu, id: 2, genre: "engager", plancher: true }, { ...attendu, id: 3 }]);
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
      ["mail introuvable : il n'est plus dans la boîte", TC.mailIntrouvable],
      // Une pièce du mail : dite comme telle, jamais « déjà traitée » (la proposition attend toujours).
      ["pièce jointe introuvable", TC.pieces.disparues(1)],
      ["pièce jointe refusée", TC.pieces.refusee],
      ["clone en pause : rien ne part", TC.enPause],
      ["compte Google débranché : rien ne part", TC.compteDebranche],
      ["compte débranché : rien ne part", TC.compteDebranche],
      ["incertain : réponse de Google perdue", TC.reponsePerdue],
      ["incertain : réponse de Microsoft perdue", TC.reponsePerdue],
    ]) {
      porte.reponse = { erreur };
      expect(await (await file(ecrit({ geste: "oui", id: 1 }))).json()).toEqual({ erreur: attendu });
    }
    // Faute de preuve au plancher : le refus le dit, avec les facteurs lus à l'instant (la fenêtre propose ce qui existe).
    porte.reponse = { erreur: "preuve d'identité attendue : confirmez votre identité" };
    expect(await (await file(ecrit({ geste: "oui", id: 1 }))).json()).toEqual({ erreur: TC.preuvePlancher, preuve: true, facteurs: { cle: true, code: false } });
    porte.statut = 500;
    expect((await file(ecrit({ geste: "oui", id: 1 }))).status).toBe(503);
  });

  it("le clone qui attend (lot 3 de l'audit, 3.5) : 409, l'écran se relit ; rien d'autre ne passe pour lui", async () => {
    porte.statut = 400;
    porte.reponse = { erreur: "clone en attente : rien ne part" };
    const r = await file(ecrit({ geste: "oui", id: 1 }));
    expect(r.status).toBe(409);
    expect(await r.json()).toEqual({ erreur: TC.erreurGenerale, attente: true });
    porte.reponse = { erreur: "clone en pause : rien ne part" };
    expect(await (await file(ecrit({ geste: "oui", id: 1 }))).json()).toEqual({ erreur: TC.enPause });
  });

  it("la proposition d'un agent en pause ou archivé (lot M1 de la barre) : 409, et lequel", async () => {
    porte.statut = 409;
    for (const [erreur, repos] of [["agent en pause : rien ne part", "pause"], ["agent archivé : rien ne part", "archive"]]) {
      porte.reponse = { erreur };
      for (const c of [{ geste: "oui", id: 1 }, { geste: "modifier", id: 1, corps: "Bonjour Julie." }]) {
        const r = await file(ecrit(c));
        expect(r.status).toBe(409);
        expect(await r.json()).toEqual({ erreur: TC.erreurGenerale, repos });
      }
    }
    // Un autre refus 409 de la porte reste une panne.
    porte.reponse = { erreur: "autre chose" };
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

describe("les mains Google, côté console (C4.2)", () => {
  const ecritJ = (corps: unknown, origine = "https://app.megga.ai") =>
    new Request("https://app.megga.ai/api/clone/journal", { method: "POST", headers: { "content-type": "application/json", origin: origine }, body: JSON.stringify(corps) });

  it("le journal : relu au nom du titulaire ; un envoi s'annule, une fois", async () => {
    porte.reponse = [];
    expect(await (await lireJournal(lu("/api/clone/journal"))).json()).toEqual([]);
    porte.reponse = { annule: true };
    expect(await (await journal(ecritJ({ geste: "annuler", id: 7 }))).json()).toEqual({ annule: true });
    expect(porte.appels.at(-1)).toEqual({ methode: "POST", chemin: "/journal/7/annuler", corps: {} });
    porte.statut = 400;
    porte.reponse = { erreur: "envoi introuvable ou déjà parti" };
    expect(await (await journal(ecritJ({ geste: "annuler", id: 7 }))).json()).toEqual({ erreur: TC.dejaParti });
    expect((await journal(ecritJ({ geste: "annuler", id: 7 }, "https://pirate.example"))).status).toBe(403);
    for (const c of [{ geste: "supprimer", id: 7 }, { geste: "annuler", id: "7" }, { geste: "annuler", id: 0 }, { geste: "annuler", id: 1e300 }]) expect((await journal(ecritJ(c))).status).toBe(400);
    etat.titulaire = null;
    expect((await lireJournal(lu("/api/clone/journal"))).status).toBe(401);
  });

  it("le « oui » d'un mail rend sa ligne d'envoi ; l'accès refusé est dit", async () => {
    porte.reponse = { etat: "valide", envoi: 12, part: "2026-11-23T12:00:20.000Z", autre: "x" };
    expect(await (await file(ecrit({ geste: "oui", id: 3 }))).json()).toEqual({ etat: "valide", envoi: 12, part: "2026-11-23T12:00:20.000Z" });
    porte.reponse = { etat: "valide", envoi: "12" };
    expect(await (await file(ecrit({ geste: "oui", id: 3 }))).json()).toEqual({ etat: "valide" });
    porte.statut = 400;
    porte.reponse = { erreur: "actions non autorisées : autoriser les actions dans Mes comptes" };
    expect(await (await file(ecrit({ geste: "oui", id: 3 }))).json()).toEqual({ erreur: TC.actionsNonAutorisees });
    porte.reponse = { erreur: "compte Google à rebrancher" };
    expect(await (await file(ecrit({ geste: "oui", id: 3 }))).json()).toEqual({ erreur: TC.aRebrancher });
  });

  it("l'autorisation d'agir passe à la porte seulement quand elle est demandée", async () => {
    vi.stubEnv("GOOGLE_COMPTES_URL", "https://accounts.google.com");
    porte.reponse = { url: "https://accounts.google.com/o/oauth2/v2/auth?x=1" };
    const lien = (corps: unknown) =>
      new Request("https://app.megga.ai/api/clone/comptes/lien", { method: "POST", headers: { "content-type": "application/json", origin: "https://app.megga.ai" }, body: JSON.stringify(corps) });
    // L'autorisation d'agir rouvre la boîte : l'accord exprès aussi (lot 1 de l'audit).
    await lienCompte(lien({ service: "gmail", ecriture: true, accord: true }));
    await lienCompte(lien({ service: "gmail", ecriture: "oui", accord: true }));
    await lienCompte(lien({ service: "gmail", accord: true }));
    expect(porte.appels.map((a) => a.corps)).toEqual([{ service: "gmail", ecriture: true }, { service: "gmail" }, { service: "gmail" }]);
  });

  it("une ligne du journal dit ce que Google en dit ; le texte seulement s'il est parti ; des liens de Google seulement", () => {
    const l = (resultat: string, sortie: LigneJournal["sortie"]): LigneJournal => ({ id: 1, domaine: "mails", genre: "envoyer", apercu: { outil: "envoyer_mail" }, cause: null, resultat, sortie, le: "" });
    expect(etatLigne(l("valide", { etat: "en_attente", lien: null }))).toBe(TC.resultats.en_attente);
    expect(etatLigne(l("valide", { etat: "parti", lien: null }))).toBe(TC.resultats.valide);
    expect(etatLigne(l("valide", { etat: "annule", lien: null }))).toBe(TC.resultats.annule);
    expect(etatLigne(l("valide_lot", null))).toBe(TC.resultats.valide_lot);
    expect(textePartie(l("valide", { etat: "parti", lien: null }))).toBe(true);
    expect(textePartie(l("valide", { etat: "echec", lien: null }))).toBe(false);
    expect(textePartie(l("valide", { etat: "en_attente", lien: null }))).toBe(false);
    expect(textePartie(l("fait", null))).toBe(true);
    expect(textePartie(l("refuse", null))).toBe(false);
    expect(lienSur("https://mail.google.com/mail/?authuser=a#all/f")).toBe("https://mail.google.com/mail/?authuser=a#all/f");
    expect(lienSur("https://www.google.com/calendar/event?eid=x")).toBe("https://www.google.com/calendar/event?eid=x");
    expect(lienSur("https://mail.google.com.pirate.example/")).toBeNull();
    expect(lienSur("javascript:alert(1)")).toBeNull();
    // Une adresse que le navigateur ramènerait ailleurs (une redirection de Google) : refusée.
    expect(lienSur("https://www.google.com/calendar/../url?q=https://pirate.example")).toBeNull();
    expect(lienSur("http://mail.google.com/mail/x")).toBeNull();
    // Un état inconnu n'est jamais montré tel quel.
    expect(etatLigne(l("inconnu", { etat: "autre", lien: null }))).toBe(TC.actions.autre);
    // Le texte parti, avec sa signature, une fois.
    const parti = { outil: "envoyer_mail" as const, a: { adresse: "a@b.fr", nom: null }, sujet: "s", corps: "Bonjour", reponseA: null, signature: "Rédigé avec mon assistant" };
    expect(texteParti(parti)).toBe("Bonjour\n\nRédigé avec mon assistant");
    expect(texteParti({ ...parti, corps: "Bonjour\n\nRédigé avec mon assistant" })).toBe("Bonjour\n\nRédigé avec mon assistant");
    expect(texteParti({ ...parti, signature: undefined })).toBe("Bonjour");
  });
});

describe("l'action en mots", () => {
  const julie = { adresse: "julie@atelier.fr", nom: "Julie Martin" };
  const mail: Apercu = { outil: "envoyer_mail", a: julie, sujet: "Re: jeudi", corps: "Bonjour", reponseA: { de: julie, sujet: "jeudi" } };

  const evenementVide: Apercu = { outil: "creer_evenement", titre: "", debut: "", fin: "", avec: [] };

  it("une phrase et un verbe pour chaque action", () => {
    expect(phrase(mail)).toBe("Répondre à Julie Martin");
    expect(phrase({ ...mail, reponseA: null, a: { adresse: "x@y.fr", nom: null } })).toBe("Écrire à x@y.fr");
    expect(phrase({ outil: "archiver_mail", mail: { de: { adresse: "info@lettre.fr", nom: "Lettre" }, sujet: "Novembre" } })).toBe("Archiver le mail de Lettre");
    expect(phrase({ outil: "archiver_mail", mail: null })).toBe(TC.actions.archiver);
    // Un expéditeur sans adresse lisible : le mail se dit sans lui.
    const sans = { de: { adresse: "", nom: null }, sujet: "Novembre" };
    expect(phrase({ outil: "archiver_mail", mail: sans })).toBe(TC.actions.archiver);
    expect(phrase({ outil: "etiqueter_mail", mail: sans, etiquette: "Lettres" })).toBe(TC.actions.etiqueter);
    expect(causeEnMots({ genre: "mail", ...sans }, evenementVide)).toBe(TC.causes.mailRecu);
    const evenement: Apercu = { outil: "creer_evenement", titre: "Point budget", debut: "2026-12-01T14:00", fin: "2026-12-01T15:30", avec: [] };
    expect(phrase(evenement)).toBe("Créer « Point budget »");
    expect(verbe(evenement)).toBe(TC.creerEvenement);
    expect(verbe({ ...evenement, avec: [julie] })).toBe(TC.inviter);
    expect(verbe(mail)).toBe(TC.envoyer);
    expect(plage("2026-12-01T14:00", "2026-12-01T15:30")).toBe("mar. 1 déc., 14 h à 15 h30");
    expect(plage("2026-12-01T14:00", "2026-12-02T09:00")).toBe("mar. 1 déc., 14 h à mer. 2 déc., 9 h");
  });

  it("étiqueter, modifier, répondre à une invitation (C4.2c) : une phrase et un verbe", () => {
    expect(phrase({ outil: "etiqueter_mail", mail: { de: julie, sujet: "Facture" }, etiquette: "Factures" })).toBe("Étiqueter le mail de Julie Martin");
    expect(verbe({ outil: "etiqueter_mail", mail: null, etiquette: "x" })).toBe(TC.etiqueter);
    const ev = { titre: "Point budget", debut: "2026-12-01T14:00", fin: "2026-12-01T15:00", avec: ["paul@x.fr"] };
    expect(phrase({ outil: "modifier_evenement", evenement: ev, debut: "2026-12-01T16:00" })).toBe("Modifier « Point budget »");
    expect(phrase({ outil: "modifier_evenement", evenement: null })).toBe(TC.actions.modifierUn);
    expect(verbe({ outil: "modifier_evenement", evenement: ev })).toBe(TC.modifier);
    expect(phrase({ outil: "repondre_invitation", evenement: ev, reponse: "accepted" })).toBe("Accepter « Point budget »");
    expect(phrase({ outil: "repondre_invitation", evenement: ev, reponse: "declined" })).toBe("Décliner « Point budget »");
    expect(phrase({ outil: "repondre_invitation", evenement: null, reponse: "declined" })).toBe("Décliner une invitation");
    // Une réponse inconnue, même une clé de tout objet, n'est jamais une phrase (ni ne fait planter l'écran).
    for (const reponse of ["autre", "toString", "constructor", "__proto__", "hasOwnProperty"])
      expect(phrase({ outil: "repondre_invitation", evenement: ev, reponse })).toBe(TC.actions.autre);
    expect(phrase({ outil: "repondre_invitation", evenement: ev, reponse: "tentative" })).toBe("Répondre « Peut-être » à « Point budget »");
    expect(verbe({ outil: "repondre_invitation", evenement: ev, reponse: "declined" })).toBe(TC.envoyerReponse);
  });

  it("la cause, sauf quand elle redit l'action", () => {
    expect(causeEnMots({ genre: "demande", texte: "Réponds à Julie" }, mail)).toBe("Votre demande : « Réponds à Julie »");
    expect(causeEnMots({ genre: "demande", texte: "x".repeat(300) }, mail)).toHaveLength("Votre demande : « ".length + 141 + " »".length);
    // Une réponse au mail qui l'a provoquée : la cause redirait l'expéditeur et le sujet.
    expect(causeEnMots({ genre: "mail", de: julie, sujet: "jeudi" }, mail)).toBeNull();
    expect(causeEnMots({ genre: "mail", de: { adresse: "paul@x.fr", nom: "Paul" }, sujet: "Devis" }, mail)).toBe("Mail de Paul : Devis");
    // Un autre mail de la même personne que celui auquel on répond : la cause reste.
    expect(causeEnMots({ genre: "mail", de: julie, sujet: "Facture" }, mail)).toBe("Mail de Julie Martin : Facture");
    const archive: Apercu = { outil: "archiver_mail", mail: { de: julie, sujet: "jeudi" } };
    expect(causeEnMots({ genre: "mail", de: julie, sujet: "jeudi" }, archive)).toBeNull();
    expect(causeEnMots({ genre: "mail" }, archive)).toBe(TC.causes.mailRecu);
    // Étiqueter le mail qui l'a provoqué : la cause redirait l'expéditeur et l'objet.
    expect(causeEnMots({ genre: "mail", de: julie, sujet: "jeudi" }, { outil: "etiqueter_mail", mail: { de: julie, sujet: "jeudi" }, etiquette: "x" })).toBeNull();
    // De même quand l'adresse de l'expéditeur ne se lit pas.
    const sans = { de: { adresse: "", nom: null }, sujet: "jeudi" };
    expect(causeEnMots({ genre: "mail", ...sans }, { outil: "archiver_mail", mail: sans })).toBeNull();
    // Une réponse qui part à une autre adresse que celle de l'expéditeur, ou à un expéditeur illisible : la cause reste.
    expect(causeEnMots({ genre: "mail", ...sans }, { ...mail, reponseA: sans })).toBe(TC.causes.mailRecu);
    expect(causeEnMots({ genre: "mail", de: julie, sujet: "jeudi" }, { ...mail, a: { adresse: "compta@x.fr", nom: null } })).toBe("Mail de Julie Martin : jeudi");
    expect(causeEnMots(null, archive)).toBeNull();
  });
});

describe("la ligne d'une carte (la toile, À valider)", () => {
  const mail: Apercu = { outil: "envoyer_mail", a: { adresse: "julie@exemple.ch", nom: "Julie" }, sujet: "Devis", corps: "Bonjour", reponseA: null };
  it("le service : le compte direct branché du domaine s'il est seul, le serveur d'un appel tiers", () => {
    expect(serviceDe({ domaine: "mails", apercu: mail }, ["gmail", "google_agenda"])).toEqual({ nom: "Gmail", logo: "/logos/gmail.svg" });
    expect(serviceDe({ domaine: "agenda", apercu: { outil: "creer_evenement" } }, ["gmail", "outlook_agenda"])).toEqual({ nom: "Agenda Outlook", logo: "/logos/outlook.svg" });
    // Deux boîtes branchées : la carte ne dit pas laquelle, rien plutôt qu'un service faux.
    expect(serviceDe({ domaine: "mails", apercu: mail }, ["gmail", "outlook"])).toBeNull();
    expect(serviceDe({ domaine: "mails", apercu: mail }, [])).toBeNull();
    // Un domaine inconnu, même nommé comme une propriété d'objet, ne rend rien.
    expect(serviceDe({ domaine: "constructor", apercu: mail }, ["gmail"])).toBeNull();
    const tiers: Apercu = { outil: "k-stripe:engager", serveur: "k-stripe", nom: "payer", arguments: {} } as Apercu;
    expect(serviceDe({ domaine: "k-stripe", apercu: tiers }, [])).toEqual({ nom: "k-stripe", logo: "/logos/stripe.svg" });
    // Un serveur qui n'est pas une application à clé : son nom, sans logo.
    const autre: Apercu = { outil: "x:agir", serveur: "https://outil.exemple/mcp", nom: "agir", arguments: {} } as Apercu;
    expect(serviceDe({ domaine: "x", apercu: autre }, [])).toEqual({ nom: "https://outil.exemple/mcp", logo: null });
  });
  it("« Plus que 3 h » : seulement dans les 12 dernières heures, arrondi à l'heure du dessus", () => {
    const t0 = Date.parse("2026-12-13T10:00:00Z");
    const dans = (ms: number) => new Date(t0 + ms).toISOString();
    expect(heuresRestantes(dans(46 * 3_600_000), t0)).toBeNull();
    expect(heuresRestantes(dans(12 * 3_600_000 + 1), t0)).toBeNull();
    expect(heuresRestantes(dans(12 * 3_600_000), t0)).toBe(12);
    expect(heuresRestantes(dans(2 * 3_600_000 + 60_000), t0)).toBe(3);
    expect(heuresRestantes(dans(60_000), t0)).toBe(1);
    expect(heuresRestantes(dans(0), t0)).toBeNull();
    expect(heuresRestantes("pas une date", t0)).toBeNull();
    expect(TC.plusQue(3)).toBe("Plus que 3 h");
  });
});

describe("la carte d'une routine à relais", () => {
  const lue = { id: 1, agent: 1, domaine: "mails", genre: "envoyer", outil: "archiver_mail", apercu: { outil: "archiver_mail" } as Apercu, motif: "routine", lot: false, cree: "", expire: "" };
  const cause = (c: unknown) => carte({ ...lue, cause: c } as Parameters<typeof carte>[0]).cause;

  it("garde l'agent dont le clone a repris le travail, et rien d'illisible", () => {
    expect(cause({ genre: "routine", titre: "Relances", relais: 2, autre: "x" })).toEqual({ genre: "routine", titre: "Relances", relais: 2 });
    for (const faux of ["2", 0, -1, 1.5, null]) expect(cause({ genre: "routine", relais: faux })).toEqual({ genre: "routine" });
  });

  it("nomme le clone et l'agent, ou un agent supprimé", () => {
    expect(TC.prepareDApres("Nilo", "Margaux")).toBe("Préparé par Nilo, d'après le travail de\u00A0Margaux");
    expect(TC.prepareDApres("Nilo", null)).toBe("Préparé par Nilo, d'après le travail d'un de vos agents");
  });
});

it("les signaux d'une carte : ceux que l'écran connaît, et rien d'autre", () => {
  const lue = { id: 1, domaine: "mails", genre: "envoyer", outil: "archiver_mail", apercu: { outil: "archiver_mail" } as Apercu, cause: null, motif: "routine", lot: false, cree: "", expire: "" };
  expect(carte({ ...lue, signaux: ["lien", "autre", "non_verifie", "inconnu"] }).signaux).toEqual(["inconnu", "non_verifie", "lien"]);
  for (const signaux of [undefined, [], ["autre"], "lien", null]) expect(carte({ ...lue, signaux })).not.toHaveProperty("signaux");
});
