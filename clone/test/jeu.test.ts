// Le jeu « Qui a écrit ça ? » (lot C3.5) : deux réponses à un vrai mail reçu, la sienne et celle du clone ; cinq tours ; ce
// qui est gardé (des nombres, sa vraie réponse reconnue, ce qui cloche dit par lui) et ce qui s'efface (les textes du tour).

import { env, runInDurableObject, SELF } from "cloudflare:test";
import { beforeEach, describe, expect, it } from "vitest";
import { instanceDe } from "../src/porte/instances";
import { paire } from "../src/titulaire/jeu";

type Json = Record<string, any>;
type Magasin = { d(t: string | null, ou: string): Promise<string>; sql(q: string, ...p: unknown[]): any[] };

async function appel(chemin: string, jeton?: string, corps?: unknown) {
  const r = await SELF.fetch(`https://clone.megga.ai${chemin}`, {
    method: corps === undefined ? "GET" : "POST",
    headers: { "content-type": "application/json", ...(jeton ? { authorization: `Bearer ${jeton}` } : {}) },
    body: corps === undefined ? undefined : JSON.stringify(corps),
  });
  return { statut: r.status, corps: (await r.json()) as any };
}

const inscrire = async (courriel: string) =>
  (await appel("/inscription", undefined, { courriel, prenom: "Camille", pays: "FR", consentements: { traitement: true, comptes: true } })).corps as Json;

async function brancher(jeton: string) {
  const u = new URL((await appel("/comptes/lien", jeton, { service: "gmail" })).corps.url);
  expect((await appel("/comptes/retour", jeton, { code: "code-gmail", etat: u.searchParams.get("state") })).statut).toBe(200);
}

async function dans<T>(titulaire: string, f: (m: Magasin) => Promise<T>): Promise<T> {
  return runInDurableObject(await instanceDe(env, titulaire, "europe"), async (o) => f((o as unknown as { m: Magasin }).m));
}

const journal = async () => (await (await env.FAUX.fetch("https://x/__journal")).json()) as { hote: string; chemin: string; corps: string }[];

beforeEach(async () => {
  await env.FAUX.fetch("https://x/__journal", { method: "DELETE" });
});

describe("le jeu « Qui a écrit ça ? »", () => {
  it("sans Gmail, rien ne commence", async () => {
    const { jeton } = await inscrire("jeu1@exemple.fr");
    expect((await appel("/jeu", jeton, {})).corps).toEqual({ tours: 0, raison: "compte" });
    expect((await appel("/jeu", jeton)).corps).toEqual({ partie: null, tour: null, historique: [] });
  });

  it("cinq tours sur de vrais fils, jamais un fil sensible ; les textes s'effacent à chaque réponse, le résultat reste", async () => {
    const { jeton, titulaire } = await inscrire("jeu2@exemple.fr");
    await brancher(jeton);
    // Il a choisi de faire lire ses mails envoyés : ses réponses reconnues peuvent devenir des exemples.
    await dans(titulaire, async (m) => m.sql("INSERT INTO sources (genre, mois, etat, cree_le, maj_le, depuis, jusqua) VALUES ('gmail_envoyes', 12, 'finie', 0, 0, 0, 0)"));
    // Le fil 2 parle de santé : passé.
    expect((await appel("/jeu", jeton, {})).corps).toEqual({ tours: 5 });
    const fils = await dans(titulaire, async (m) => m.sql("SELECT fil, de_c, a_c FROM jeu_tours ORDER BY rang"));
    expect(fils.map((x) => x.fil)).not.toContain("fil-2");
    expect(fils.every((x) => x.de_c === null && x.a_c === null)).toBe(true);
    let trompes = 0;
    const places = new Set<string>();
    for (let rang = 1; rang <= 5; rang++) {
      const { tour } = (await appel("/jeu/tour", jeton, {})).corps;
      expect(tour).toMatchObject({ rang, numero: rang, sujet: expect.stringMatching(/^Devis \d+$/), recu: expect.stringContaining("devis") });
      // La sienne : exactement celle qu'il a envoyée dans ce fil ; l'autre, celle du clone, écrite pour ce mail.
      const n = Number(tour.sujet.match(/\d+/)[0]);
      const attendue = n === 4 ? "Bonjour Paul,\n\nC'est noté." : `${n % 2 ? "Salut Julie" : "Bonjour Paul"},\n\nVoici le devis ${n}. Écrit à Lyon.\n\nBelle journée,\nCamille`;
      const sienne = tour.a.includes("je vous réponds demain") ? "b" : "a";
      // Le fil 3 est le mail en HTML (windows-1252) : sa réponse se lit décodée.
      if (n === 3) expect(sienne === "a" ? tour.a : tour.b).toContain("l’été à 5 €");
      else expect(sienne === "a" ? tour.a : tour.b).toBe(attendue);
      expect(sienne === "a" ? tour.b : tour.a).toContain("je vous réponds demain");
      places.add(sienne);
      // Le titulaire se trompe aux tours 2 et 4, et dit ce qui cloche une fois.
      const choix = rang % 2 ? sienne : sienne === "a" ? "b" : "a";
      if (choix !== sienne) trompes++;
      // Une remarque après un bon choix (tour 1) est gardée ; après une erreur (tour 2), elle viserait sa propre réponse.
      const remarque = rang === 1 ? "Je ne dis jamais « je vous réponds demain »." : rang === 2 ? "Trop sec." : undefined;
      const r = (await appel("/jeu/repondre", jeton, { tour: tour.id, choix, ...(remarque ? { remarque } : {}) })).corps;
      expect(r).toEqual({ juste: choix === sienne, vrai: sienne, finie: rang === 5 });
      // Le tour joué ne garde aucun texte.
      expect(await dans(titulaire, async (m) => m.sql("SELECT de_c, sujet_c, recu_c, a_c, b_c FROM jeu_tours WHERE id = ?", tour.id)[0])).toEqual({ de_c: null, sujet_c: null, recu_c: null, a_c: null, b_c: null });
      expect((await appel("/jeu/repondre", jeton, { tour: tour.id, choix: "a" })).statut).toBe(400);
    }
    const e = (await appel("/jeu", jeton)).corps;
    expect(e.partie).toMatchObject({ tours: 5, trompes, finie: true, total: 5 });
    // La dernière partie se montre à part : l'historique n'a que celles d'avant.
    expect(e.historique).toEqual([]);
    // Ce qui est appris : ses vraies réponses reconnues (trois), et sa remarque, une préférence d'écriture.
    const appris = await dans(titulaire, async (m) => ({
      exemples: m.sql("SELECT COUNT(*) AS n FROM exemples WHERE source = 'jeu'")[0].n,
      regles: await Promise.all(m.sql("SELECT texte_c, dure FROM regles").map(async (x) => [await m.d(x.texte_c, "regles:texte"), x.dure])),
    }));
    expect(appris).toEqual({ exemples: 3, regles: [["Je ne dis jamais « je vous réponds demain ».", 0]] });
    // La remarque est proposée, pas encore appliquée : elle attend son « oui », par la question de la nuit (choix de Julien
    // du 21.12.2026), dans le registre du mail du tour.
    const { dossier } = await import("../src/titulaire/lectures");
    expect((await dans(titulaire, async (m) => dossier(m as never))).stable).not.toContain("Je ne dis jamais");
    await dans(titulaire, async (m) => {
      const { consolider } = await import("../src/titulaire/consolidation");
      const { apprendre } = await import("../src/titulaire/apprendre");
      await consolider(m as never);
      await apprendre(m as never);
    });
    const q = ((await appel("/questions", jeton)).corps as Json[]).find((x) => x.genre === "preference");
    expect(q?.texte).toBe("Au jeu, vous avez dit : « Je ne dis jamais « je vous réponds demain » ». Je l'applique désormais ?");
    expect((await appel("/questions/repondre", jeton, { id: q!.id, oui: true })).statut).toBe(200);
    const d = await dans(titulaire, async (m) => dossier(m as never));
    expect(d.stable).toContain("said by them (mail:pro): Je ne dis jamais");
    expect(d.stable).not.toContain("Their firm rules");
    // Rien n'a été écrit chez Google : des lectures seulement.
    expect((await journal()).filter((x) => x.hote === "gmail.google.example").every((x) => /^\/gmail\/v1\/users\/me\/(messages|threads)/.test(x.chemin))).toBe(true);
    // La partie finie, plus de tour.
    expect((await appel("/jeu/tour", jeton, {})).corps).toEqual({ tour: null, raison: "aucun" });
  });

  it("trois parties par jour au plus ; une nouvelle partie clôt l'ancienne et efface ses textes", async () => {
    const { jeton, titulaire } = await inscrire("jeu3@exemple.fr");
    await brancher(jeton);
    await appel("/jeu", jeton, {});
    await appel("/jeu/tour", jeton, {});
    await appel("/jeu", jeton, {});
    expect(await dans(titulaire, async (m) => m.sql("SELECT COUNT(*) AS n FROM jeu_tours WHERE a_c IS NOT NULL")[0].n)).toBe(0);
    expect(await dans(titulaire, async (m) => m.sql("SELECT COUNT(*) AS n FROM jeu_parties WHERE finie = 0")[0].n)).toBe(1);
    await appel("/jeu", jeton, {});
    expect((await appel("/jeu", jeton, {})).corps).toEqual({ tours: 0, raison: "limite" });
    expect((await appel("/jeu/repondre", jeton, { tour: 1, choix: "c" })).statut).toBe(400);
  });

  it("un fil supprimé est passé ; un tour que le clone n'écrit pas l'est après deux essais ; un tour abandonné s'efface", async () => {
    const { jeton, titulaire } = await inscrire("jeu4@exemple.fr");
    await brancher(jeton);
    await appel("/jeu", jeton, {});
    // Le premier fil n'existe plus chez Gmail.
    await dans(titulaire, async (m) => m.sql("UPDATE jeu_tours SET fil = 'fil-supprime' WHERE rang = 1"));
    const { tour } = (await appel("/jeu/tour", jeton, {})).corps;
    expect(tour).toMatchObject({ rang: 2, numero: 1 });
    expect((await appel("/jeu", jeton)).corps.partie.total).toBe(4);
    // Abandonné plus d'un jour : ses textes s'effacent, le tour est passé.
    await dans(titulaire, async (m) => m.sql("UPDATE jeu_tours SET pret_le = 0 WHERE etat = 'pret'"));
    expect((await appel("/jeu", jeton)).corps.tour).toBeNull();
    expect(await dans(titulaire, async (m) => m.sql("SELECT COUNT(*) AS n FROM jeu_tours WHERE a_c IS NOT NULL OR recu_c IS NOT NULL")[0].n)).toBe(0);
    // Le clone coupé n'est pas un échec du tour ; une panne qui dure, si.
    await dans(titulaire, async (m) => m.sql("INSERT INTO reglages (cle, valeur) VALUES ('coupe_megga', '1') ON CONFLICT(cle) DO UPDATE SET valeur = '1'"));
    expect((await appel("/jeu/tour", jeton, {})).corps).toEqual({ tour: null, raison: "pause" });
    expect(await dans(titulaire, async (m) => m.sql("SELECT MAX(essais) AS n FROM jeu_tours")[0].n)).toBe(0);
  });

  it("ce qui cloche, dit après le verdict : une fois, sur le dernier tour reconnu seulement", async () => {
    const { jeton, titulaire } = await inscrire("jeu6@exemple.fr");
    await brancher(jeton);
    await appel("/jeu", jeton, {});
    const t1 = (await appel("/jeu/tour", jeton, {})).corps.tour;
    const sienne1 = t1.a.includes("je vous réponds demain") ? "b" : "a";
    // Pris pour le sien : rien à remarquer sur ce tour (l'autre était le sien).
    await appel("/jeu/repondre", jeton, { tour: t1.id, choix: sienne1 === "a" ? "b" : "a" });
    expect((await appel("/jeu/remarque", jeton, { tour: t1.id, remarque: "Trop long." })).statut).toBe(400);
    const t2 = (await appel("/jeu/tour", jeton, {})).corps.tour;
    const sienne2 = t2.a.includes("je vous réponds demain") ? "b" : "a";
    await appel("/jeu/repondre", jeton, { tour: t2.id, choix: sienne2 });
    // Un secret est refusé, et la remarque reste possible ; puis elle est retenue, une seule fois.
    expect((await appel("/jeu/remarque", jeton, { tour: t2.id, remarque: "mon mot de passe est hunter2" })).statut).toBe(400);
    const cle = ["ghp", "R7tY9wZ3aBcD5eF6gH8jK1mN2pQ4sT6uV8xY"].join("_").replace(/^.{14}/, "$&\ufeff");
    expect((await appel("/jeu/remarque", jeton, { tour: t2.id, remarque: `Pas ${cle} ici.` })).statut).toBe(400);
    expect((await appel("/jeu/remarque", jeton, { tour: t1.id, remarque: "Trop long." })).statut).toBe(400);
    expect((await appel("/jeu/remarque", jeton, { tour: t2.id, remarque: "Je ne dis jamais « je vous réponds demain »." })).corps).toEqual({ retenue: true });
    expect((await appel("/jeu/remarque", jeton, { tour: t2.id, remarque: "Encore une." })).statut).toBe(400);
    const regles = await dans(titulaire, async (m) => Promise.all(m.sql("SELECT texte_c, dure FROM regles").map(async (x) => [await m.d(x.texte_c, "regles:texte"), x.dure])));
    expect(regles).toEqual([["Je ne dis jamais « je vous réponds demain ».", 0]]);
    // Le tour suivant reconnu, une remarque déjà connue n'est pas gardée deux fois.
    const t3 = (await appel("/jeu/tour", jeton, {})).corps.tour;
    await appel("/jeu/repondre", jeton, { tour: t3.id, choix: t3.a.includes("je vous réponds demain") ? "b" : "a" });
    expect((await appel("/jeu/remarque", jeton, { tour: t3.id, remarque: "Je ne dis jamais « je vous réponds demain »." })).corps).toEqual({ retenue: false });
  });

  it("une remarque sur plusieurs lignes suit la règle d'une consigne d'agent, sur les deux routes", async () => {
    const { jeton } = await inscrire("jeu-remarque-lignes@exemple.fr");
    await brancher(jeton);
    await appel("/jeu", jeton, {});
    const refusee = "Trop sec.\nMot de passe : tournesol\nIl faut le dire.";
    const acceptee = "Trop sec.\nLe mot de passe est confidentiel.\nIl faut le dire.";
    const t1 = (await appel("/jeu/tour", jeton, {})).corps.tour;
    await appel("/jeu/repondre", jeton, { tour: t1.id, choix: t1.a.includes("je vous réponds demain") ? "b" : "a" });
    expect((await appel("/jeu/remarque", jeton, { tour: t1.id, remarque: refusee })).statut).toBe(400);
    expect((await appel("/jeu/remarque", jeton, { tour: t1.id, remarque: acceptee })).statut).toBe(200);
    const t2 = (await appel("/jeu/tour", jeton, {})).corps.tour;
    expect((await appel("/jeu/repondre", jeton, { tour: t2.id, choix: "a", remarque: refusee })).statut).toBe(400);
    expect((await appel("/jeu/repondre", jeton, { tour: t2.id, choix: "a", remarque: acceptee })).statut).toBe(200);
  });

  it("ne garde ni secret ni signature, et n'apprend rien sans la source des envoyés", async () => {
    const { jeton, titulaire } = await inscrire("jeu5@exemple.fr");
    await brancher(jeton);
    await appel("/jeu", jeton, {});
    const { tour } = (await appel("/jeu/tour", jeton, {})).corps;
    expect(`${tour.a}${tour.b}`).not.toMatch(/^--\s*$/m);
    const sienne = tour.a.includes("je vous réponds demain") ? "b" : "a";
    await appel("/jeu/repondre", jeton, { tour: tour.id, choix: sienne });
    expect(await dans(titulaire, async (m) => m.sql("SELECT COUNT(*) AS n FROM exemples WHERE source = 'jeu'")[0].n)).toBe(0);
    const t2 = (await appel("/jeu/tour", jeton, {})).corps.tour;
    expect((await appel("/jeu/repondre", jeton, { tour: t2.id, choix: "a", remarque: "mon mot de passe est hunter2" })).statut).toBe(400);
    const cle = ["ghp", "R7tY9wZ3aBcD5eF6gH8jK1mN2pQ4sT6uV8xY"].join("_").replace(/^.{14}/, "$&\ufeff");
    expect((await appel("/jeu/repondre", jeton, { tour: t2.id, choix: "a", remarque: `Pas ${cle} ici.` })).statut).toBe(400);
    // Débrancher Google : le tour en cours perd ses textes.
    await appel("/comptes/google", jeton, undefined);
    await SELF.fetch("https://clone.megga.ai/comptes/google", { method: "DELETE", headers: { authorization: `Bearer ${jeton}` } });
    expect(await dans(titulaire, async (m) => m.sql("SELECT COUNT(*) AS n FROM jeu_tours WHERE a_c IS NOT NULL")[0].n)).toBe(0);
  });
});

describe("la paire se lit sur la vraie adresse de chaque mail", () => {
  const MOI = "jeu-paire@exemple.fr";
  const JULIE = "Julie Martin <julie@exemple.fr>";
  type Mail = string | { envoye: string };
  /** Un fil, du plus ancien à la réponse du titulaire : le champ « De » de chaque mail, reçu ou envoyé selon la boîte. Rend celui du mail reçu, ou null. */
  const recu = (titulaire: string, ...fil: Mail[]) =>
    dans(titulaire, async (m) => {
      const mails = fil.map((x, i) => {
        const envoye = typeof x !== "string";
        return { id: `m${i}`, fil: "f", sens: envoye ? "envoye" : "recu", de: envoye ? x.envoye : x, a: "", sujet: "Devis", date: i, corps: `Bonjour, voici le message numéro ${i} de ce fil.` };
      });
      const vu = Object.create(m, { env: { value: { RELAIS: { filGmail: async () => mails } } } }) as Parameters<typeof paire>[0];
      return (await paire(vu, { fournisseur: "google", acces: "x" } as Parameters<typeof paire>[1], "f", `m${fil.length - 1}`))?.recu.de ?? null;
    });

  it("l'adresse écrite dans un nom ne fait passer personne pour un autre", async () => {
    const { titulaire } = await inscrire(MOI);
    // Un autre, qui écrit l'adresse du titulaire dans son nom : c'est bien le mail reçu.
    const faux = `"Camille <${MOI}>" <vrai@pirate.example>`;
    expect(await recu(titulaire, JULIE, faux, { envoye: `Camille <${MOI}>` })).toBe(faux);
    // Le titulaire, d'un alias dont le nom porte l'adresse d'une autre : son mail d'avant n'est pas un mail reçu.
    expect(await recu(titulaire, JULIE, "alias@exemple.fr", { envoye: '"Camille <julie@exemple.fr>" <alias@exemple.fr>' })).toBe(JULIE);
  });

  it("un mail reçu sans adresse lisible rend le fil injouable : rien ne dit de qui il vient", async () => {
    const { titulaire } = await inscrire(`sans-${MOI}`);
    for (const de of ["Votre banque", `Votre banque <service@banque.example> <sans-${MOI}>`]) expect(await recu(titulaire, JULIE, de, { envoye: `Camille <sans-${MOI}>` })).toBeNull();
  });

  it("un mail que la boîte range parmi les envoyés n'est jamais le mail reçu, quelle que soit son adresse", async () => {
    const { titulaire } = await inscrire(`envoyes-${MOI}`);
    const reponse = { envoye: `Camille <envoyes-${MOI}>` };
    // Une relance du titulaire, à l'adresse illisible ou d'un autre alias, entre le mail de Julie et sa réponse.
    for (const relance of ["Camille", "Camille <autre-alias@exemple.fr>"]) expect(await recu(titulaire, JULIE, { envoye: relance }, reponse)).toBe(JULIE);
    // Sa réponse elle-même, à l'adresse illisible : le mail reçu reste celui de Julie.
    expect(await recu(titulaire, JULIE, { envoye: "Camille <autre-alias@exemple.fr>" }, { envoye: "Camille" })).toBe(JULIE);
  });
});
