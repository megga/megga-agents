// Les sources de l'ingestion, choisies par le titulaire (lot C3.1) : le relais lit Gmail et l'agenda (ici, un faux Google),
// l'instance garde chiffré, extrait, puis efface les corps ; reprise au même point, jeton renouvelé, autorisation retirée,
// plafond de 0,50 $, arrêt et effacement de ce qui vient d'une source. La porte et l'instance ne sortent jamais elles-mêmes.

import { env, runDurableObjectAlarm, runInDurableObject, SELF } from "cloudflare:test";
import { beforeEach, describe, expect, it } from "vitest";
import { instanceDe } from "../src/porte/instances";
import { faire } from "../src/titulaire/faire";
import { SCHEMA, VERSION_SCHEMA } from "../src/titulaire/schema";
import { duClone } from "../src/titulaire/mains";
import { brancherBoite } from "./c3-outils";
import { dossier, exemple, PERSONNES_DEDUITES, sansCitations } from "../src/titulaire/lectures";
import { adressesConfirmees } from "../src/titulaire/moteur";
import { consolider } from "../src/titulaire/consolidation";

type Json = Record<string, any>;
type Magasin = { c(t: string, ou: string): Promise<string>; d(t: string | null, ou: string): Promise<string>; sql(q: string, ...p: unknown[]): any[] };

async function appel(chemin: string, jeton?: string, corps?: unknown, methode?: string) {
  const r = await SELF.fetch(`https://clone.megga.ai${chemin}`, {
    method: methode ?? (corps === undefined ? "GET" : "POST"),
    headers: { "content-type": "application/json", ...(jeton ? { authorization: `Bearer ${jeton}` } : {}) },
    body: corps === undefined ? undefined : JSON.stringify(corps),
  });
  return { statut: r.status, corps: (await r.json()) as any };
}

const inscrire = async (courriel: string) =>
  (await appel("/inscription", undefined, { courriel, prenom: "Camille", pays: "FR", consentements: { traitement: true, comptes: true } })).corps as Json;

async function brancher(jeton: string, service: string, code: string) {
  const u = new URL((await appel("/comptes/lien", jeton, { service })).corps.url);
  expect((await appel("/comptes/retour", jeton, { code, etat: u.searchParams.get("state") })).statut).toBe(200);
}

/** Dans l'instance : son magasin, pour lire et préparer ce que les essais vérifient. */
async function dans<T>(titulaire: string, f: (m: Magasin) => Promise<T>): Promise<T> {
  return runInDurableObject(await instanceDe(env, titulaire, "europe"), async (o) => f((o as unknown as { m: Magasin }).m));
}

/** Les lots d'une source, joués l'un après l'autre par l'alarme, sans attendre leur heure. */
async function jouer(titulaire: string, tours = 20) {
  const stub = await instanceDe(env, titulaire, "europe");
  for (let i = 0; i < tours; i++) {
    const reste = await dans(titulaire, async (m) => {
      m.sql("UPDATE echeances SET quand = 0 WHERE genre = 'source' AND quand < ?", Date.now() + 2 * 3600_000);
      return m.sql("SELECT COUNT(*) AS n FROM echeances WHERE genre = 'source' AND quand = 0")[0].n as number;
    });
    if (!reste) return;
    await runDurableObjectAlarm(stub);
  }
}

const sources = async (jeton: string) => Object.fromEntries(((await appel("/sources", jeton)).corps as Json[]).map((s) => [s.genre, s]));
const journal = async () => (await (await env.FAUX.fetch("https://x/__journal")).json()) as { hote: string; chemin: string; q: string; corps: string }[];
const compteur = (titulaire: string, nom: string) => dans(titulaire, async (m) => (m.sql("SELECT valeur FROM compteurs WHERE nom = ?", nom)[0]?.valeur as number) ?? 0);

beforeEach(async () => {
  await env.FAUX.fetch("https://x/__journal", { method: "DELETE" });
  await env.GARDE.fetch("https://x/__journal", { method: "DELETE" });
});

describe("les sources de l'ingestion", () => {
  it("se choisissent une fois le compte branché, avec leur période ; choisies deux fois, une seule suite d'échéances", async () => {
    const { jeton, titulaire } = await inscrire("sources1@exemple.fr");
    let s = await sources(jeton);
    expect(s.gmail_envoyes).toMatchObject({ service: "gmail", branche: false, etat: "non_choisie", moisParDefaut: 12 });
    expect((await appel("/sources", jeton, { genre: "gmail_envoyes" }, "PUT")).statut).toBe(400);
    await brancher(jeton, "gmail", "code-gmail");
    expect((await appel("/sources", jeton, { genre: "gmail_envoyes", mois: 30 }, "PUT")).statut).toBe(400);
    expect((await appel("/sources", jeton, { genre: "inconnue" }, "PUT")).statut).toBe(400);
    expect((await appel("/sources", jeton, { genre: "agenda" }, "PUT")).statut).toBe(400); // l'agenda n'est pas branché
    s = (await appel("/sources", jeton, { genre: "gmail_envoyes" }, "PUT")).corps.reduce((a: Json, x: Json) => ({ ...a, [x.genre]: x }), {});
    expect(s.gmail_envoyes).toMatchObject({ branche: true, etat: "en_cours", mois: 12, lus: 0 });
    await appel("/sources", jeton, { genre: "gmail_envoyes" }, "PUT");
    await appel("/sources", jeton, { genre: "gmail_envoyes", mois: 6 }, "PUT");
    expect(await dans(titulaire, async (m) => m.sql("SELECT COUNT(*) AS n FROM echeances WHERE genre = 'source'")[0].n)).toBe(1);
  });

  it("lit les mails envoyés par lots, extrait sans les citations, puis efface les corps ; rien ne reste de brut", async () => {
    const { jeton, titulaire } = await inscrire("sources2@exemple.fr");
    await brancher(jeton, "gmail", "code-gmail");
    await appel("/sources", jeton, { genre: "gmail_envoyes" }, "PUT");
    await jouer(titulaire);
    expect((await sources(jeton)).gmail_envoyes).toMatchObject({ etat: "finie", lus: 25, estimation: 25 });
    // Deux pages de Gmail (20, puis 5), lues par le relais seul ; la même recherche pour les deux.
    const lectures = (await journal()).filter((x) => x.hote === "gmail.google.example" && x.chemin === "/gmail/v1/users/me/messages");
    expect(lectures).toHaveLength(2);
    expect(new URLSearchParams(lectures[0].q).get("q")).toBe(new URLSearchParams(lectures[1].q).get("q"));
    expect(new URLSearchParams(lectures[1].q).get("pageToken")).toBe("20");
    expect(await (await env.GARDE.fetch("https://x/__journal")).json()).toEqual([]);
    // L'extraction : le mail en windows-1252 décodé, sans sa pièce jointe ; le mail cité, sans ce qu'il cite.
    const extractions = (await journal()).filter((x) => x.chemin.endsWith("/chat/completions") && x.corps.includes("Extract from these emails")).map((x) => x.corps);
    expect(extractions.length).toBeGreaterThan(0);
    const tout = extractions.join("");
    expect(tout).toContain("l’été à 5 €");
    expect(tout).toContain("C'est noté.");
    expect(tout).not.toContain("PIECE JOINTE");
    expect(tout).not.toContain("pirate");
    const etat = await dans(titulaire, async (m) => {
      const mails = m.sql("SELECT corps_c, externe, source, lu_par_ingestion FROM mails WHERE source = 'gmail_envoyes'");
      const corps = await Promise.all(mails.map((x) => m.d(x.corps_c, "mails:corps")));
      const style = m.sql("SELECT description_c, source FROM styles WHERE contexte = 'mail:fr:pro'");
      return {
        nombre: mails.length,
        corpsVides: corps.every((c) => c === ""),
        externes: new Set(mails.map((x) => x.externe)).size,
        extraits: mails.every((x) => x.lu_par_ingestion === 1),
        // Deux exemples par lot au plus, des passages tels quels, jamais un passage inventé.
        exemples: await Promise.all(m.sql("SELECT texte_c, contexte, ref FROM exemples").map(async (x) => ({ texte: await m.d(x.texte_c, "exemples:texte"), contexte: x.contexte, ref: x.ref }))),
        personnes: m.sql("SELECT COUNT(*) AS n FROM personnes WHERE source = 'gmail_envoyes' AND confirme = 0")[0].n,
        style: style.length,
        styleSource: style[0]?.source,
        styleTexte: style[0] ? await m.d(style[0].description_c, "styles:description") : "",
      };
    });
    expect(etat).toMatchObject({ nombre: 25, corpsVides: true, externes: 25, extraits: true, personnes: 2, style: 1, styleSource: "gmail_envoyes" });
    expect(etat.exemples).toHaveLength(4);
    expect(etat.exemples.every((x) => /^Voici le devis \d+\. Écrit à Lyon\.$/.test(x.texte) && x.contexte === "mail:pro" && x.ref)).toBe(true);
    expect(etat.styleTexte).toContain("cloture: Belle journée");
    expect(etat.styleTexte).not.toContain("pirate");
    // L'extraction est passée par les modèles maison seulement (données brutes) ; sa dépense est comptée.
    expect((await journal()).filter((x) => x.chemin === "/v1/messages")).toEqual([]);
    expect(await compteur(titulaire, "ingestion_cout_micro")).toBeGreaterThan(0);
    // Choisie de nouveau sur une autre période : la lecture repart du début, et rien n'est gardé deux fois.
    await env.FAUX.fetch("https://x/__journal", { method: "DELETE" });
    await appel("/sources", jeton, { genre: "gmail_envoyes", mois: 6 }, "PUT");
    await jouer(titulaire);
    expect((await journal()).filter((x) => x.chemin === "/gmail/v1/users/me/messages")).toHaveLength(2);
    expect(await dans(titulaire, async (m) => m.sql("SELECT COUNT(*) AS n FROM mails WHERE source = 'gmail_envoyes'")[0].n)).toBe(25);
    expect((await sources(jeton)).gmail_envoyes.etat).toBe("finie");
  });

  it("les mails envoyés par le clone n'entrent pas dans l'ingestion des envoyés : ni personne, ni question, ni style", async () => {
    const { jeton, titulaire } = await inscrire("sources10@exemple.fr");
    await brancher(jeton, "gmail", "code-gmail");
    // Les 25 envoyés de la boîte, partis du clone : la moitié retenue par ses outils (source 'outil'), l'autre dans ses sorties seulement.
    await dans(titulaire, async (m) => {
      for (let i = 0; i < 25; i++) {
        m.sql("INSERT INTO sorties (genre, part_le, etat, externe, fil, cree_le) VALUES ('mail', ?, 'parti', ?, ?, ?)", Date.now(), `env-${i}`, `fil-${i}`, Date.now());
        if (i % 2)
          m.sql(
            "INSERT INTO mails (sens, de_c, a_c, sujet_c, corps_c, le, lu, externe, fil, source) VALUES ('envoye', ?, ?, ?, ?, ?, 1, ?, ?, 'outil')",
            await m.c("camille@gmail.example", "mails:de"),
            await m.c("Inconnu <inconnu@exemple.fr>", "mails:a"),
            await m.c(`Devis ${i}`, "mails:sujet"),
            await m.c("", "mails:corps"),
            Date.now(),
            `env-${i}`,
            `fil-${i}`,
          );
      }
    });
    await appel("/sources", jeton, { genre: "gmail_envoyes" }, "PUT");
    await jouer(titulaire);
    expect((await sources(jeton)).gmail_envoyes.etat).toBe("finie");
    expect((await journal()).filter((x) => x.chemin.endsWith("/chat/completions") && x.corps.includes("Extract from these emails"))).toEqual([]);
    const etat = await dans(titulaire, async (m) => {
      await consolider(m as never);
      return {
        repris: m.sql("SELECT COUNT(*) AS n FROM mails WHERE source = 'gmail_envoyes'")[0].n,
        outils: m.sql("SELECT COUNT(*) AS n FROM mails WHERE source = 'outil'")[0].n,
        personnes: m.sql("SELECT COUNT(*) AS n FROM personnes")[0].n,
        questions: m.sql("SELECT COUNT(*) AS n FROM questions")[0].n,
        styles: m.sql("SELECT COUNT(*) AS n FROM styles")[0].n,
        exemples: m.sql("SELECT COUNT(*) AS n FROM exemples")[0].n,
      };
    });
    expect(etat).toEqual({ repris: 0, outils: 12, personnes: 0, questions: 0, styles: 0, exemples: 0 });
  });

  it("un envoyé dont l'identifiant de message vient du clone, sans aucune sortie, n'est ni repris ni extrait ; le jeu n'en fait pas une paire", async () => {
    const { jeton, titulaire } = await inscrire("sources12@exemple.fr");
    // Les envoyés 0 et 1 de cette boîte sont partis du clone (« <…@clone.megga.ai> ») ; aucune sortie ne les garde (plus de
    // sept jours, une copie après un nouvel essai). Le 2 n'est connu que par une sortie ; les 3 à 5 sont du titulaire.
    await brancherBoite(jeton, "clone");
    await dans(titulaire, async (m) => m.sql("INSERT INTO sorties (genre, part_le, etat, externe, cree_le) VALUES ('mail', ?, 'parti', 'b-clone-e2', ?)", Date.now(), Date.now()));
    await appel("/sources", jeton, { genre: "gmail_envoyes" }, "PUT");
    await jouer(titulaire);
    expect((await sources(jeton)).gmail_envoyes.etat).toBe("finie");
    const repris = await dans(titulaire, async (m) => m.sql("SELECT externe FROM mails WHERE source = 'gmail_envoyes' ORDER BY externe").map((x) => x.externe));
    expect(repris).toEqual(["b-clone-e3", "b-clone-e4", "b-clone-e5"]);
    const extractions = (await journal()).filter((x) => x.corps.includes("Extract from these emails"));
    expect(extractions.length).toBeGreaterThan(0);
    for (const n of [0, 1, 2]) expect(extractions.some((x) => x.corps.includes(`Subject: Projet ${n}\\n`))).toBe(false);
    // Le jeu : jamais une réponse du clone en guise de la sienne (ni donc un exemple de son style).
    await appel("/jeu", jeton, {});
    const envoyes = await dans(titulaire, async (m) => m.sql("SELECT envoye FROM jeu_tours").map((x) => x.envoye as string));
    expect(envoyes.length).toBeGreaterThan(0);
    expect(envoyes.filter((x) => ["b-clone-e0", "b-clone-e1", "b-clone-e2"].includes(x))).toEqual([]);
  });

  it("dans les reçus, un identifiant de message de clone ne fait rien écarter (le clone d'un autre client, ou qui l'imite)", async () => {
    const { jeton, titulaire } = await inscrire("sources15@exemple.fr");
    // Les reçus 0 et 1 de cette boîte portent « <…@clone.megga.ai> ».
    await brancherBoite(jeton, "clone");
    await appel("/sources", jeton, { genre: "gmail_recus" }, "PUT");
    await jouer(titulaire);
    const repris = await dans(titulaire, async (m) => m.sql("SELECT externe FROM mails WHERE source = 'gmail_recus' ORDER BY externe").map((x) => x.externe));
    expect(repris).toEqual(["b-clone-r0", "b-clone-r1"]);
  });

  it("un mail écrit par le clone dans la boîte d'exemple n'est pas repris par son ingestion", async () => {
    const { titulaire } = await inscrire("sources16@exemple.fr");
    const l = await dans(titulaire, async (m) => {
      await faire(m as never, "envoyer_mail", { a: "inconnu@exemple.fr", sujet: "Devis", corps: "Bonjour" });
      return m.sql("SELECT lu_par_ingestion FROM mails WHERE sens = 'envoye' AND source IS NULL");
    });
    expect(l).toEqual([{ lu_par_ingestion: 1 }]);
  });

  it("le relais rend l'identifiant de message, chez Gmail (en-têtes seuls et mail entier) et chez Outlook", async () => {
    const { jeton, titulaire } = await inscrire("sources13@exemple.fr");
    await brancher(jeton, "gmail", "code-gmail");
    const gmail = await dans(titulaire, async (m) => {
      const acces = (JSON.parse(await m.d(m.sql("SELECT jetons_c FROM comptes WHERE fournisseur = 'google'")[0].jetons_c, "comptes:google")) as { acces: string }).acces;
      const relais = (m as unknown as { env: { RELAIS: any } }).env.RELAIS;
      return { lot: (await relais.lotGmail({ acces, recherche: "in:sent", nombre: 2, corps: false })).mails, un: await relais.mailGmail({ acces, id: "env-7" }) };
    });
    expect(gmail.lot.map((x: Json) => x.messageId)).toEqual(gmail.lot.map((x: Json) => `<${x.id}@gmail.example>`));
    expect(gmail.un.messageId).toBe("<env-7@gmail.example>");
    const b = await inscrire("sources14-outlook@exemple.fr");
    await brancher(b.jeton, "outlook", "code-outlook");
    const outlook = await dans(b.titulaire, async (m) => {
      const acces = (JSON.parse(await m.d(m.sql("SELECT jetons_c FROM comptes WHERE fournisseur = 'microsoft'")[0].jetons_c, "comptes:microsoft")) as { acces: string }).acces;
      return (await (m as unknown as { env: { RELAIS: any } }).env.RELAIS.lotOutlook({ acces, recherche: { dossier: "envoyes" }, nombre: 2, corps: false })).mails;
    });
    expect(outlook.length).toBeGreaterThan(0);
    expect(outlook.every((x: Json) => /^<env-\d+@outlook\.example>$/.test(x.messageId))).toBe(true);
  });

  it("duClone reconnaît l'identifiant de message du clone, et lui seul", () => {
    expect(duClone("<a1b2@clone.megga.ai>")).toBe(true);
    expect(duClone(" <A1B2@Clone.Megga.AI> ")).toBe(true);
    expect(duClone("<a1b2@gmail.example>")).toBe(false);
    expect(duClone("<a1b2@clone.megga.ai.pirate.example>")).toBe(false);
    expect(duClone(undefined)).toBe(false);
    expect(duClone("")).toBe(false);
  });

  it("une personne confirmée dont la ligne porte deux adresses n'en rend aucune sûre", async () => {
    const { titulaire } = await inscrire("sources14@exemple.fr");
    const sures = await dans(titulaire, async (m) => {
      m.sql("INSERT INTO personnes (nom_c, courriel_c, source, confirme, cree_le) VALUES (?, ?, 'accueil', 1, ?)", await m.c("Deux", "personnes:nom"), await m.c("a@x.fr, b@y.fr", "personnes:courriel"), Date.now());
      m.sql("INSERT INTO personnes (nom_c, courriel_c, source, confirme, cree_le) VALUES (?, ?, 'accueil', 1, ?)", await m.c("Marc", "personnes:nom"), await m.c("Marc <marc@exemple.fr>", "personnes:courriel"), Date.now());
      return [...(await adressesConfirmees(m as never))];
    });
    expect(sures).toContain("marc@exemple.fr");
    expect(sures).not.toContain("a@x.fr");
    expect(sures).not.toContain("b@y.fr");
  });

  it("sans les citations en allemand et en italien, sans couper une phrase ordinaire", () => {
    expect(sansCitations("Hallo Paul,\n\nPasst.\n\nAm 3. Okt. 2026 um 10:00 schrieb Inconnu <pirate@exemple.fr>:\n> Text")).toBe("Hallo Paul,\n\nPasst.");
    expect(sansCitations("Ciao Paolo,\n\nVa bene.\n\nIl giorno 3 ott 2026 alle 10:00 Inconnu <pirate@exemple.fr> ha scritto:\n> Testo")).toBe("Ciao Paolo,\n\nVa bene.");
    for (const entete of ["Von: Inconnu <pirate@exemple.fr>", "Da: Inconnu <pirate@exemple.fr>", "Gesendet: Montag, 3. Oktober 2026", "Inviato: lunedì 3 ottobre 2026"])
      expect(sansCitations(`Grazie.\n\n${entete}\nAltro`)).toBe("Grazie.");
    // Une espace insécable avant le deux-points (l'usage français, repris par certains logiciels).
    for (const entete of ["De\u00a0: Inconnu <pirate@exemple.fr>", "Von\u202f: Inconnu", "Da\u00a0: Inconnu"]) expect(sansCitations(`Merci.\n\n${entete}\nAltro`)).toBe("Merci.");
    const ordinaire = "Da domani lavoro a Roma.\nIl cliente ha scritto che arriva.\nAm Montag schrieb er uns: alles gut.\nVon heute an.";
    expect(sansCitations(ordinaire)).toBe(ordinaire);
  });

  it("un exemple d'écriture : les retours en « / », sans « / » ni blanc à la fin, vite même sur une entrée piégée", () => {
    expect(exemple("Bonjour Marc,\n\nÀ demain.\n")).toBe("Bonjour Marc, / / À demain.");
    expect(exemple("Merci\n/\n \t")).toBe("Merci");
    expect(exemple("voir www.x.ch/ /  ")).toBe("voir www.x.ch");
    expect(exemple("Prix : 1/2")).toBe("Prix : 1/2");
    expect(exemple("a /\u200b")).toBe("a /");
    const debut = performance.now();
    expect(exemple("a" + "/\t".repeat(22) + "/x")).toBe("a" + "/ ".repeat(22) + "/x");
    expect(performance.now() - debut).toBeLessThan(100);
  });

  it("noter_personne refuse plusieurs adresses, sans rien noter ; une adresse seule est notée, normalisée", async () => {
    const { titulaire } = await inscrire("sources11@exemple.fr");
    const r = await dans(titulaire, async (m) => {
      const refus = await faire(m as never, "noter_personne", { nom: "Marc", courriel: "a@x.fr, b@y.fr" }).then(
        () => "",
        (x: Error) => x.message,
      );
      const apres = m.sql("SELECT COUNT(*) AS n FROM personnes")[0].n;
      await faire(m as never, "noter_personne", { nom: "Marc", courriel: "Marc <Marc@Exemple.fr>" }, undefined, undefined, undefined, false, undefined, ["Marc, c'est marc@exemple.fr."]);
      const l = m.sql("SELECT courriel_c FROM personnes");
      return { refus, apres, courriels: await Promise.all(l.map((x) => m.d(x.courriel_c, "personnes:courriel"))) };
    });
    expect(r.refus).toMatch(/invalid email address/);
    expect(r.apres).toBe(0);
    expect(r.courriels).toEqual(["marc@exemple.fr"]);
  });

  it.each([
    ["un morceau de celle qu'il a écrite", ["Pierre, c'est jean\u2011pierre@exemple.ch."]],
    ["une autre que celle qu'il a écrite", ["Pierre, c'est pierre@exemple.com."]],
    ["aucune adresse dans ses mots", ["Pierre est mon associé."]],
    ["ses mots inconnus : le tour n'est pas de lui, ou un contenu a été lu", undefined],
  ])("noter_personne ne garde pas une adresse que le titulaire n'a pas écrite, sans rien noter : %s", async (_cas, sesMots) => {
    const { titulaire } = await inscrire(`sources-${crypto.randomUUID().slice(0, 8)}@exemple.fr`);
    await dans(titulaire, async (m) => {
      const noter = (courriel?: string) => faire(m as never, "noter_personne", { nom: "Pierre", ...(courriel ? { courriel } : {}) }, undefined, undefined, undefined, false, undefined, sesMots);
      await expect(noter("pierre@exemple.ch")).rejects.toThrow("write this person's full email address");
      expect(m.sql("SELECT COUNT(*) AS n FROM personnes")[0].n).toBe(0);
      // Sans adresse, la personne se note toujours.
      expect(await noter()).toBe("Noted.");
      expect(m.sql("SELECT courriel_c FROM personnes")).toEqual([{ courriel_c: null }]);
    });
  });

  it("lit les mails reçus, en tire qui écrit, les services et ce qui attend, puis efface leur corps ; l'agenda sur une période bornée", async () => {
    const { jeton, titulaire } = await inscrire("sources3@exemple.fr");
    await brancher(jeton, "gmail", "code-gmail");
    await brancher(jeton, "google_agenda", "code-agenda");
    await appel("/sources", jeton, { genre: "gmail_recus" }, "PUT");
    await appel("/sources", jeton, { genre: "agenda", mois: 2 }, "PUT");
    await jouer(titulaire);
    const s = await sources(jeton);
    expect(s.gmail_recus).toMatchObject({ etat: "finie", lus: 3 });
    expect(s.agenda).toMatchObject({ etat: "finie", lus: 2, mois: 2 });
    const j = await journal();
    expect(new URLSearchParams(j.find((x) => x.chemin === "/gmail/v1/users/me/messages")!.q).get("q")).not.toContain("in:inbox");
    const agenda = new URLSearchParams(j.find((x) => x.chemin === "/calendar/v3/calendars/primary/events")!.q);
    expect(Date.parse(agenda.get("timeMax")!) - Date.now()).toBeGreaterThan(300 * 86_400_000);
    expect(Date.parse(agenda.get("timeMax")!) - Date.now()).toBeLessThan(400 * 86_400_000);
    const lu = await dans(titulaire, async (m) => {
      const mails = m.sql("SELECT sujet_c, corps_c FROM mails WHERE source = 'gmail_recus' ORDER BY le");
      const ev = m.sql("SELECT titre_c, debut, avec_c FROM evenements WHERE source = 'agenda' ORDER BY debut");
      return {
        sujets: await Promise.all(mails.map((x) => m.d(x.sujet_c, "mails:sujet"))),
        corps: await Promise.all(mails.map((x) => m.d(x.corps_c, "mails:corps"))),
        titres: await Promise.all(ev.map((x) => m.d(x.titre_c, "evenements:titre"))),
        avec: ev[0].avec_c ? JSON.parse(await m.d(ev[0].avec_c, "evenements:avec")) : [],
        boite: JSON.parse(await faire(m as never, "chercher_mails", {})).length,
        nonLus: m.sql("SELECT COUNT(*) AS n FROM mails WHERE sens = 'recu' AND lu = 0 AND archive = 0 AND source IS NULL")[0].n,
        attend: await Promise.all(m.sql("SELECT sujet_c FROM mails WHERE attend = 1").map((x) => m.d(x.sujet_c, "mails:sujet"))),
        services: await Promise.all(m.sql("SELECT valeur_c FROM faits WHERE source = 'gmail_recus'").map((x) => m.d(x.valeur_c, "faits:valeur"))),
        personnes: await Promise.all(m.sql("SELECT courriel_c FROM personnes WHERE source = 'gmail_recus' ORDER BY id").map((x) => m.d(x.courriel_c, "personnes:courriel"))),
      };
    });
    expect(lu).toEqual({
      // Les en-têtes d'un reçu que rien n'attend se vident avec le corps (choix de Julien du 22.12.2026, entetes.ts).
      sujets: ["Question 0", "", ""],
      corps: ["", "", ""],
      titres: ["Rendez-vous avec Julie", "Congés"],
      avec: ["julie@exemple.fr"],
      // Gmail branché (lot C4.2), le clone cherche dans la vraie boîte : les trois reçus, sous les numéros de l'ingestion.
      boite: 3,
      nonLus: 0,
      attend: ["Question 0"],
      // Ce qu'un mail demande de noter ne l'est pas : seulement un nom de service, sans adresse.
      services: ["EDF"],
      personnes: ["facture@edf.example", "julie@exemple.fr"],
    });
  });

  it("renouvelle un jeton expiré une fois ; une autorisation retirée rend le compte à rebrancher, et le même compte seul le rebranche", async () => {
    const { jeton, titulaire } = await inscrire("sources4@exemple.fr");
    await brancher(jeton, "gmail", "code-gmail");
    const expirer = (renouvellement?: string) =>
      dans(titulaire, async (m) => {
        const j = JSON.parse(await m.d(m.sql("SELECT jetons_c FROM comptes WHERE fournisseur = 'google'")[0].jetons_c, "comptes:google"));
        m.sql("UPDATE comptes SET jetons_c = ? WHERE fournisseur = 'google'", await m.c(JSON.stringify({ ...j, expire: 0, ...(renouvellement ? { renouvellement } : {}) }), "comptes:google"));
      });
    await expirer();
    await appel("/sources", jeton, { genre: "gmail_envoyes" }, "PUT");
    await jouer(titulaire);
    expect((await sources(jeton)).gmail_envoyes.etat).toBe("finie");
    // Deux pages lues, un seul renouvellement : le jeton neuf est gardé pour la suivante.
    expect((await journal()).filter((x) => x.chemin === "/gmail/v1/users/me/messages")).toHaveLength(2);
    const renouvellements = (await journal()).filter((x) => x.chemin === "/token" && new URLSearchParams(x.corps).get("grant_type") === "refresh_token");
    expect(renouvellements).toHaveLength(1);
    // L'autorisation retirée chez Google : la source attend, le compte reste visible, à rebrancher.
    await expirer("rt-revoque");
    await appel("/sources", jeton, { genre: "gmail_recus" }, "PUT");
    await jouer(titulaire);
    expect((await sources(jeton)).gmail_recus.etat).toBe("a_rebrancher");
    expect((await appel("/accueil", jeton)).corps.comptes).toEqual([{ service: "gmail", etat: "a_rebrancher", compte: "camille@gmail.example", agir: false }]);
    // Un autre compte Google ne prend pas sa place.
    const u = new URL((await appel("/comptes/lien", jeton, { service: "google_agenda" })).corps.url);
    expect((await appel("/comptes/retour", jeton, { code: "code-autre-compte", etat: u.searchParams.get("state") })).statut).toBe(400);
    // Le même compte rebranché : la source reprend là où elle en était.
    await brancher(jeton, "gmail", "code-gmail");
    await jouer(titulaire);
    expect((await sources(jeton)).gmail_recus).toMatchObject({ etat: "finie", lus: 3 });
    // Débrancher un compte à rebrancher marche aussi.
    await expirer("rt-revoque");
    await appel("/sources", jeton, { genre: "gmail_recus", mois: 2 }, "PUT");
    await jouer(titulaire);
    expect((await appel("/comptes/google", jeton, undefined, "DELETE")).statut).toBe(200);
    expect((await appel("/accueil", jeton)).corps.comptes).toEqual([]);
  });

  it("reprend à la page où une panne l'a arrêtée ; au plafond, s'arrête sans garder de corps, et l'agenda continue", async () => {
    const { jeton, titulaire } = await inscrire("sources5@exemple.fr");
    await brancher(jeton, "gmail", "code-gmail");
    const acces = (valeur: string) =>
      dans(titulaire, async (m) => {
        const j = JSON.parse(await m.d(m.sql("SELECT jetons_c FROM comptes WHERE fournisseur = 'google'")[0].jetons_c, "comptes:google"));
        m.sql("UPDATE comptes SET jetons_c = ? WHERE fournisseur = 'google'", await m.c(JSON.stringify({ ...j, acces: valeur }), "comptes:google"));
      });
    await appel("/sources", jeton, { genre: "gmail_envoyes" }, "PUT");
    await jouer(titulaire, 2); // la première page lue, puis extraite
    // Un accès que Google refuse (la panne) : la page ne bouge pas, rien n'est perdu.
    await acces("refuse");
    await jouer(titulaire, 1);
    expect((await sources(jeton)).gmail_envoyes).toMatchObject({ etat: "en_cours", lus: 20 });
    expect(await compteur(titulaire, "google_en_panne")).toBe(1);
    await acces("at-code-gmail");
    await jouer(titulaire);
    expect((await sources(jeton)).gmail_envoyes).toMatchObject({ etat: "finie", lus: 25 });
    const pages = (await journal()).filter((x) => x.chemin === "/gmail/v1/users/me/messages").map((x) => new URLSearchParams(x.q).get("pageToken"));
    expect(pages).toEqual([null, "20", "20"]);

    // Au plafond, entre la lecture d'une page et son extraction : la source s'arrête, et les corps lus s'effacent.
    const b = await inscrire("sources5b@exemple.fr");
    await brancher(b.jeton, "gmail", "code-gmail");
    await appel("/sources", b.jeton, { genre: "gmail_envoyes" }, "PUT");
    await jouer(b.titulaire, 1);
    await dans(b.titulaire, async (m) => m.sql("INSERT INTO compteurs (nom, valeur) VALUES ('ingestion_cout_micro', 500000) ON CONFLICT(nom) DO UPDATE SET valeur = 500000"));
    await jouer(b.titulaire, 1);
    expect((await sources(b.jeton)).gmail_envoyes.etat).toBe("plafond");
    const corps = await dans(b.titulaire, async (m) =>
      Promise.all(m.sql("SELECT corps_c FROM mails WHERE source = 'gmail_envoyes'").map((x) => m.d(x.corps_c, "mails:corps"))),
    );
    expect(corps).toHaveLength(20);
    expect(corps.every((c) => c === "")).toBe(true);
    await appel("/sources", b.jeton, { genre: "gmail_recus" }, "PUT");
    await jouer(b.titulaire);
    expect((await sources(b.jeton)).gmail_recus.etat).toBe("plafond");
    await brancher(b.jeton, "google_agenda", "code-agenda");
    await appel("/sources", b.jeton, { genre: "agenda" }, "PUT");
    await jouer(b.titulaire);
    expect((await sources(b.jeton)).agenda.etat).toBe("finie");
  });

  it("une panne imprévue pendant un lot ne perd pas la suite : il est replanifié", async () => {
    const { jeton, titulaire } = await inscrire("sources8@exemple.fr");
    await brancher(jeton, "gmail", "code-gmail");
    await appel("/sources", jeton, { genre: "gmail_envoyes" }, "PUT");
    // Les jetons illisibles : lotSource lève.
    await dans(titulaire, async (m) => m.sql("UPDATE comptes SET jetons_c = 'illisible' WHERE fournisseur = 'google'"));
    await jouer(titulaire, 1);
    expect(await compteur(titulaire, "source_en_panne")).toBe(1);
    expect(await dans(titulaire, async (m) => m.sql("SELECT COUNT(*) AS n FROM echeances WHERE genre = 'source' AND quand > ?", Date.now() + 1800_000)[0].n)).toBe(1);
  });

  it("le dossier d'une tâche nomme vingt personnes non confirmées au plus", async () => {
    const { titulaire } = await inscrire("sources9@exemple.fr");
    const d = await dans(titulaire, async (m) => {
      for (let i = 0; i < 40; i++)
        m.sql("INSERT INTO personnes (nom_c, courriel_c, source, confirme, cree_le) VALUES (?, ?, 'gmail_envoyes', 0, ?)", await m.c(`Personne${i}`, "personnes:nom"), await m.c(`p${i}@exemple.fr`, "personnes:courriel"), Date.now());
      return (await dossier(m as never)).variable;
    });
    expect((d.match(/Personne\d+/g) ?? []).length).toBe(PERSONNES_DEDUITES);
    expect(d).toContain("Personne39");
    expect(d).not.toContain("Personne0,");
  });

  it("arrêtée, la source garde ce qu'elle a lu ; effacée, tout ce qui en vient s'efface, sauf ce que le titulaire a dit", async () => {
    const { jeton, titulaire } = await inscrire("sources6@exemple.fr");
    await appel("/accueil", jeton, { message: "Mon associé s'appelle Marc Dupont." });
    await brancher(jeton, "gmail", "code-gmail");
    await appel("/sources", jeton, { genre: "gmail_envoyes" }, "PUT");
    await jouer(titulaire);
    await appel("/sources/arreter", jeton, { genre: "gmail_envoyes" });
    expect((await sources(jeton)).gmail_envoyes.etat).toBe("arretee");
    expect(await dans(titulaire, async (m) => m.sql("SELECT COUNT(*) AS n FROM mails WHERE source = 'gmail_envoyes'")[0].n)).toBe(25);
    // Un style qui ne vient pas de cette source (dit par le titulaire, par exemple) reste.
    await dans(titulaire, async (m) => m.sql("INSERT INTO styles (contexte, description_c, maj_le, source) VALUES ('sms', ?, ?, 'accueil')", await m.c("court", "styles:description"), Date.now()));
    await appel("/sources/arreter", jeton, { genre: "gmail_envoyes", effacer: true });
    expect((await sources(jeton)).gmail_envoyes.etat).toBe("non_choisie");
    const reste = await dans(titulaire, async (m) => ({
      mails: m.sql("SELECT COUNT(*) AS n FROM mails WHERE source = 'gmail_envoyes'")[0].n,
      exemples: m.sql("SELECT COUNT(*) AS n FROM exemples WHERE source = 'gmail_envoyes'")[0].n,
      deduites: m.sql("SELECT COUNT(*) AS n FROM personnes WHERE source = 'gmail_envoyes'")[0].n,
      dites: m.sql("SELECT COUNT(*) AS n FROM personnes WHERE source = 'accueil'")[0].n,
      styles: m.sql("SELECT contexte FROM styles").map((x) => x.contexte),
      faits: m.sql("SELECT COUNT(*) AS n FROM faits WHERE source = 'gmail_envoyes'")[0].n,
      decisions: m.sql("SELECT COUNT(*) AS n FROM decisions")[0].n,
    }));
    expect(reste).toEqual({ mails: 0, exemples: 0, deduites: 0, dites: 1, styles: ["sms"], faits: 0, decisions: 0 });
    expect((await appel("/sources/arreter", jeton, { genre: "gmail_envoyes" })).statut).toBe(400);
  });

  it("une instance née en version 2 passe à la dernière version ; une instance pas encore née aussi", async () => {
    const { titulaire } = await inscrire("sources7@exemple.fr");
    const versionDe = (t: string) => dans(t, async (m) => m.sql("SELECT valeur FROM reglages WHERE cle = 'schema'")[0]?.valeur);
    const retirer = [
      "DROP INDEX mails_externe",
      "DROP INDEX mails_entetes",
      "DROP INDEX evenements_externe",
      "ALTER TABLE mails DROP COLUMN externe",
      "ALTER TABLE mails DROP COLUMN fil",
      "ALTER TABLE mails DROP COLUMN source",
      "ALTER TABLE evenements DROP COLUMN externe",
      "ALTER TABLE evenements DROP COLUMN source",
      "ALTER TABLE styles DROP COLUMN source",
      "DROP TABLE sources",
      "ALTER TABLE mails DROP COLUMN classe",
      "ALTER TABLE mails DROP COLUMN attend",
      "ALTER TABLE faits DROP COLUMN ref",
      "ALTER TABLE faits DROP COLUMN vu",
      "ALTER TABLE personnes DROP COLUMN vu",
      "ALTER TABLE personnes DROP COLUMN certitude",
      "ALTER TABLE exemples DROP COLUMN ref",
      "ALTER TABLE exemples DROP COLUMN qualite",
      "DROP TABLE decisions",
      "DROP TABLE questions",
    ];
    await runInDurableObject(await instanceDe(env, titulaire, "europe"), async (o, e) => {
      for (const q of retirer) e.storage.sql.exec(q);
      e.storage.sql.exec("UPDATE reglages SET valeur = '2' WHERE cle = 'schema'");
      // Comme au réveil : le SCHEMA d'abord (les tables neuves), puis les migrations.
      e.storage.sql.exec(SCHEMA);
      (o as unknown as { migrer(): void }).migrer();
      expect(e.storage.sql.exec("SELECT name FROM pragma_table_info('styles')").toArray().map((c) => c.name)).toContain("source");
      expect(e.storage.sql.exec("SELECT name FROM pragma_table_info('personnes')").toArray().map((c) => c.name)).toEqual(expect.arrayContaining(["vu", "certitude"]));
    });
    expect(await versionDe(titulaire)).toBe(String(VERSION_SCHEMA));
    const vierge = env.TITULAIRES.get(env.TITULAIRES.idFromName("pas-encore-nee-v2"));
    await runInDurableObject(vierge, async (o, e) => {
      for (const q of retirer) e.storage.sql.exec(q);
      e.storage.sql.exec(SCHEMA);
      (o as unknown as { migrer(): void }).migrer();
      expect(e.storage.sql.exec("SELECT name FROM pragma_table_info('mails')").toArray().map((c) => c.name)).toEqual(expect.arrayContaining(["externe", "fil", "source", "classe", "attend"]));
    });
  });
});
