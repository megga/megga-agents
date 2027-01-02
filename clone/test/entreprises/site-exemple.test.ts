// Le serveur d'exemple d'un site (contrat : docs/clone-agent/34-contrat-site.md), devant la vraie porte et la vraie instance d'une
// entreprise : ouvrir, écrire, lire, rejouer, et ce qu'un visiteur apprend quand son message ne passe pas.

import { env } from "cloudflare:test";
import { describe, expect, it, vi } from "vitest";
import { lireConfig } from "../../entreprises/site-exemple/config";
import { TEXTE_MAX } from "../../entreprises/site-exemple/serveur";
import { MESSAGE_MAX } from "../../entreprises/src/entreprise/arrivee";
import { cle, rang } from "./equipe";
import { type Json, MINUTE } from "./outils";
import { REGLAGES_SITE_EXEMPLE } from "./reglages";
import { ALERTE, CONTACT, converser, dit, nomCookie, nommer, ORIGINE, refuse, site, textes } from "./site-exemple";
import { TEXTES } from "./tours";

const REPONSE = "Nous sommes ouverts du mardi au samedi.";
const json = (corps: unknown, statut = 200, entetes: Record<string, string> = {}) => new Response(JSON.stringify(corps), { status: statut, headers: { "content-type": "application/json", ...entetes } });
const page = (texte: string) => ({ message: rang(1), messages: [{ rang: rang(2), auteur: "agent", genre: "texte", texte, le: 1 }], rang: rang(2), en_cours: false });

describe("la conversation", () => {
  it("un visiteur neuf ouvre, écrit et lit sa réponse ; il est un visiteur du site, sous l'identifiant de son cookie", async () => {
    const s = await site({ attente: 5_000 });
    const n = s.navigateur();
    expect(dit(await n.ouvrir())).toEqual({ statut: 200, corps: { ouvert: true } });
    const r = await converser(s, n, "Bonjour");
    expect(dit(r)).toEqual({
      statut: 200,
      corps: {
        messages: [
          { rang: rang(2), auteur: "regle", le: s.q.heure, morceaux: [{ texte: TEXTES.mention }] },
          { rang: rang(3), auteur: "agent", le: s.q.heure, morceaux: [{ texte: REPONSE }] },
        ],
        rang: rang(3),
        en_cours: false,
        coupe: false,
      },
    });
    expect(await s.q.sql("SELECT canal, role FROM personnes")).toEqual([{ canal: "site", role: "visiteur" }]);
    expect((await s.q.appeler("/v1/equipe/personne", {}, { personne: n.id, canal: "site" })).statut).toBe(200);
    expect(textes(await n.lire())).toEqual([TEXTES.mention, REPONSE]);
  });

  it("la réponse écrite à la main se lit depuis le dernier rang ; sans rien de neuf, la page est vide", async () => {
    const s = await site({ attente: 5_000 });
    const n = await s.ouvert();
    const { corps } = await converser(s, n, ALERTE);
    const [{ id }] = await s.q.sql("SELECT id FROM conversations");
    await s.q.appeler("/v1/equipe/repondre", { conversation: rang(id), auteur: "camille", texte: "Je vous appelle.", cle: cle() });
    await s.q.passer(0);
    const r = await n.lire({ depuis: corps.rang });
    expect([textes(r), r.corps.messages[0].auteur]).toEqual([["Je vous appelle."], "humain"]);
    await s.q.regler({ attente: 1 });
    expect((await n.lire({ depuis: r.corps.rang })).corps).toEqual({ messages: [], rang: r.corps.rang, en_cours: false });
  });

  it("le même message renvoyé ne s'écrit qu'une fois, signé de neuf, et sa réponse revient ; sous un autre texte, il est refusé", async () => {
    const s = await site({ attente: 5_000 });
    const n = await s.ouvert();
    const message = nommer();
    const premier = await converser(s, n, "Bonjour", { message });
    const rejoue = await n.ecrire("Bonjour", { message });
    expect([dit(rejoue), await s.entrants()]).toEqual([dit(premier), 1]);
    expect(dit(await n.ecrire("Bonsoir", { message }))).toEqual(refuse(409, "message"));
    expect(new Set(s.sorties.map((x) => x.entetes.get("megga-enveloppe"))).size).toBe(3);
  });

  it("deux visiteurs ne se lisent pas, même avec le rang ou le message de l'autre", async () => {
    const s = await site({ attente: 5_000 });
    const [a, b] = [await s.ouvert(), await s.ouvert()];
    const message = nommer();
    await converser(s, a, "Bonjour", { message });
    expect(b.id).not.toBe(a.id);
    await s.q.regler({ attente: 1 });
    expect((await b.lire()).corps).toEqual({ messages: [], rang: null, en_cours: false });
    await s.q.prevoir({ texte: "Nous avons une place demain." });
    await s.q.regler({ attente: 5_000 });
    expect(textes(await converser(s, b, "Et moi ?", { message }))).toEqual([TEXTES.mention, "Nous avons une place demain."]);
    expect(textes(await a.lire())).toEqual([TEXTES.mention, REPONSE]);
    expect(textes(await b.lire({ depuis: rang(1) }))).toEqual([TEXTES.mention, "Nous avons une place demain."]);
  });

  it("une conversation ouverte sans message se lit vide ; un texte illisible vaut null", async () => {
    const s = await site();
    const n = await s.ouvert();
    expect(dit(await n.lire())).toEqual({ statut: 200, corps: { messages: [], rang: null, en_cours: false } });
    s.aLaPlace = () => json({ ...page("x"), messages: [{ rang: rang(2), auteur: "agent", genre: "texte", texte: null, le: 1 }] });
    expect((await n.lire()).corps.messages).toEqual([{ rang: rang(2), auteur: "agent", le: 1, morceaux: null }]);
  });

  it("ce que la plateforme rend en plus ne passe pas au navigateur", async () => {
    const s = await site();
    const n = await s.ouvert();
    s.aLaPlace = () => json({ ...page("Bonjour"), interne: "x", messages: [{ ...page("Bonjour").messages[0], par: "camille", motif: "x" }] });
    expect((await n.ecrire("Bonjour")).corps).toEqual({ messages: [{ rang: rang(2), auteur: "agent", le: 1, morceaux: [{ texte: "Bonjour" }] }], rang: rang(2), en_cours: false, coupe: false });
  });
});

describe("le texte", () => {
  it("trop long, il est coupé entre deux signes, et la réponse le dit", async () => {
    const s = await site();
    // Un visiteur par message : une conversation n'a que 12 000 signes en attente de l'agent.
    const ecrire = async (texte: string) => (await (await s.ouvert()).ecrire(texte)).corps.coupe as boolean;
    const famille = "👨‍👩‍👧";
    const envoye = (i: number) => s.sorties[i].corps.texte as string;
    expect(await ecrire("a".repeat(TEXTE_MAX))).toBe(false);
    // Le signe commence avant la borne et finit après : il part en entier, ou pas du tout.
    for (const [i, signe] of [famille, "é".normalize("NFD"), "😀"].entries()) {
      expect(await ecrire("a".repeat(TEXTE_MAX - 1) + signe + "fin")).toBe(true);
      expect(envoye(i + 1)).toBe("a".repeat(TEXTE_MAX - 1));
    }
    // Un signe sans fin se coupe quand même, entre deux caractères.
    for (const [i, debut] of ["a", "", "aa"].entries()) {
      expect(await ecrire(debut + "\u{1F468}\u200D".repeat(2_000))).toBe(true);
      expect([envoye(i + 4).length > TEXTE_MAX - 3, envoye(i + 4).isWellFormed()], debut).toEqual([true, true]);
    }
    expect([TEXTE_MAX, await s.entrants()]).toEqual([MESSAGE_MAX, 7]);
  });

  it("une moitié de caractère est remplacée, et le message part", async () => {
    const s = await site();
    const n = await s.ouvert();
    expect((await n.ecrire(`${ALERTE} \ud83d !`)).statut).toBe(200);
    expect(s.sorties[0].corps.texte).toBe(`${ALERTE} \ufffd !`);
    expect(await s.entrants()).toBe(1);
  });

  it("vide, ou trop lourd pour la plateforme, il est refusé", async () => {
    const s = await site();
    const n = await s.ouvert();
    for (const t of ["", "  \n", 12, null]) expect(dit(await n.envoyer("/conversation/ecrire", { message: nommer(), texte: t }))).toEqual(refuse(400, "texte"));
    expect(s.sorties).toEqual([]);
    expect(dit(await n.ecrire('"'.repeat(TEXTE_MAX) + "\u0001".repeat(10)))).toMatchObject({ statut: 200 });
    expect(dit(await n.ecrire("\u0001".repeat(TEXTE_MAX)))).toEqual(refuse(400, "texte"));
  });
});

describe("un refus se dit toujours", () => {
  it("la plateforme refuse un débit : le même délai, et le moyen de joindre l'entreprise", async () => {
    const s = await site();
    const n = await s.ouvert();
    for (const [pose, attendu] of [["37", "37"], ["3600", "3600"], ["demain", "60"], ["0", "60"]]) {
      s.aLaPlace = () => json({ erreur: "trop de requêtes", motif: "plafond_messages" }, 429, { "retry-after": pose });
      const r = await n.ecrire(ALERTE);
      expect([dit(r), r.entetes.get("retry-after")]).toEqual([refuse(429, "trop_vite"), attendu]);
    }
  });

  it("le plafond de la vraie plateforme arrive au visiteur", async () => {
    const s = await site({ equipe: { plafonds: { tours_personne_jour: 50, tours_jour: 500, argent_jour: 1_000_000, messages_site_jour: 1 } } });
    const n = await s.ouvert();
    expect((await n.ecrire("Bonjour")).statut).toBe(200);
    const r = await n.ecrire("Encore");
    expect([dit(r), r.entetes.get("retry-after")]).toEqual([refuse(429, "trop_vite"), "60"]);
  });

  it("une personne bloquée l'apprend, avec le même moyen", async () => {
    const s = await site();
    const n = await s.ouvert();
    await n.ecrire("Bonjour");
    await s.q.appeler("/v1/equipe/bloquer", {}, { personne: n.id, canal: "site" });
    expect(dit(await n.ecrire(ALERTE))).toEqual(refuse(403, "refuse"));
  });

  it("la plateforme tombe, tarde, répond autre chose que du JSON, ou autre chose qu'une conversation : rien n'est dit parti", async () => {
    const s = await site({ delais: { plateforme: 50 } });
    const n = await s.ouvert();
    const reponses: (() => Promise<Response> | Response)[] = [
      () => Promise.reject(new Error("connexion coupée, clé mgk_secrete")),
      () => new Promise(() => undefined),
      () => new Response(new ReadableStream({}), { status: 200 }),
      () => new Response("<h1>502</h1>", { status: 502 }),
      () => new Response("<h1>Bienvenue</h1>"),
      () => json({ erreur: "indisponible" }, 503),
      () => json({ erreur: "appel refusé", motif: "signature" }, 401),
      () => json({ erreur: "interne", motif: "coupee" }, 409),
      () => new Response(null, { status: 302, headers: { location: "https://ailleurs.exemple/" } }),
      () => json(null),
      () => json([]),
      () => json({ ok: true }),
      () => json({ ...page("x"), messages: [null] }),
      () => json({ ...page("x"), messages: [{ texte: 12 }] }),
      () => json({ ...page("x"), rang: "3" }),
    ];
    for (const [i, r] of reponses.entries()) {
      s.aLaPlace = r;
      s.q.heure += MINUTE;
      for (const recu of [await n.ecrire(ALERTE), await n.lire()]) expect(dit(recu), String(i)).toEqual(refuse(503, "indisponible"));
    }
    s.aLaPlace = null;
    expect((await n.ecrire(ALERTE)).statut).toBe(200);
  });

  it("l'entreprise coupée par MEGGA, ou la clé retirée : indisponible, sans dire pourquoi", async () => {
    const s = await site();
    const n = await s.ouvert();
    s.config.plateforme = { ...s.config.plateforme, cle: "mge_inconnue" };
    expect(dit(await n.ecrire(ALERTE))).toEqual(refuse(503, "indisponible"));
  });

  it("un compteur en panne ferme la porte, et le dit", async () => {
    const s = await site();
    const n = await s.ouvert();
    s.comptes = { getByName: () => ({ compter: () => Promise.reject(new Error("coupé")) }) };
    expect([dit(await n.ecrire(ALERTE)), s.sorties]).toEqual([refuse(503, "indisponible"), []]);
  });
});

describe("ce qui ne sort pas", () => {
  it("ni l'identifiant, ni une clé, ni un secret, ni une adresse, ni un texte, dans une réponse ou au journal", async () => {
    const lignes: string[] = [];
    const noter = vi.spyOn(console, "log").mockImplementation((...a) => void lignes.push(a.map(String).join(" ")));
    try {
      const s = await site({ delais: { plateforme: 50 } });
      const n = s.navigateur("198.51.100.77");
      const recus = [await n.ouvrir(), await n.ecrire("Mon secret de famille"), await n.lire(), await n.ecrire("", {}), await n.ecrire("x", { personne: n.id })];
      for (const r of [() => Promise.reject(new Error(s.config.plateforme.cle)), () => json({ erreur: s.config.plateforme.secret, motif: s.config.plateforme.cle }, 401), () => json({ motif: n.id }, 503)]) {
        s.aLaPlace = r;
        recus.push(await n.ecrire("Mon secret de famille"), await n.lire());
      }
      // Une erreur inattendue peut citer ce qu'elle portait.
      const comptes = s.comptes;
      s.comptes = { getByName: () => ({ compter: () => Promise.reject(new Error(`${n.id} 198.51.100.77`)) }) };
      recus.push(await n.lire());
      s.comptes = comptes;
      s.preuve.panne = "echoue";
      recus.push(await s.navigateur("198.51.100.77").ouvrir());
      const { cle: k, secret } = s.config.plateforme;
      const tus = [n.id, k, secret, s.q.id, "198.51.100.77", s.config.secretComptes, ...s.config.secretsVisiteur.values()];
      for (const r of recus) for (const t of tus) expect(r.texte).not.toContain(t);
      // Les entêtes non plus, sauf le cookie, qui porte l'identifiant.
      for (const r of recus) for (const t of tus) expect(JSON.stringify([...r.entetes].filter(([nom]) => nom !== "set-cookie"))).not.toContain(t);
      const siennes = lignes.filter((l) => l.includes('"site"'));
      expect(siennes.length).toBeGreaterThan(3);
      for (const l of lignes) for (const t of [...tus, "secret de famille"]) expect(l).not.toContain(t);
    } finally {
      noter.mockRestore();
    }
  });

  it("le cookie ne se lit pas par la page, ne part qu'en HTTPS et vers ce seul hôte", async () => {
    const s = await site();
    const r = await s.navigateur().ouvrir();
    const [valeur, ...attributs] = r.entetes.get("set-cookie")!.split("; ");
    expect(valeur).toMatch(new RegExp(`^${nomCookie}=1\\.n\\.\\d+\\.[A-Za-z0-9_-]{43}\\.[A-Za-z0-9_-]{43}$`));
    expect(attributs.sort()).toEqual(["HttpOnly", "Max-Age=2592000", "Path=/", "SameSite=Strict", "Secure"]);
    expect([r.entetes.get("cache-control"), r.entetes.get("x-content-type-options"), r.entetes.get("access-control-allow-origin")]).toEqual(["no-store", "nosniff", null]);
  });

  it("la clé part vers l'adresse réglée, et ne suit pas une redirection", async () => {
    const s = await site();
    const n = await s.ouvert();
    const vus: Request[] = [];
    s.aLaPlace = (r) => (vus.push(r), json(page("x")));
    await n.ecrire("https://ailleurs.exemple/");
    expect(vus.map((r) => [r.url, r.method, r.redirect, r.headers.get("authorization")])).toEqual([["https://entreprises.exemple/v1/site/ecrire", "POST", "manual", `Bearer ${s.config.plateforme.cle}`]]);
  });
});

describe("le Worker entier", () => {
  it("sans service de preuve choisi, il sert les biens et n'ouvre aucune conversation", async () => {
    const appeler = (chemin: string, init?: RequestInit) => env.SITE_EXEMPLE.fetch(`${ORIGINE}${chemin}`, init);
    expect((await appeler("/biens/VT-301")).status).toBe(200);
    const r = await appeler("/conversation/ouvrir", { method: "POST", headers: { origin: ORIGINE, "content-type": "application/json", "cf-connecting-ip": "198.51.100.9" }, body: JSON.stringify({ preuve: "x" }) });
    expect([r.status, await r.json()]).toEqual([503, { refus: "preuve_indisponible", contact: CONTACT }]);
  });

  it("un réglage absent ou mal formé l'arrête", () => {
    expect([...lireConfig(REGLAGES_SITE_EXEMPLE).secretsVisiteur.keys()]).toEqual([1, 2]);
    const faux: [string, string][] = [
      ["CONTACT", " "], ["ORIGINE", "http://www.agence-tilleul.exemple"], ["ORIGINE", `${ORIGINE}/`], ["PLATEFORME", "http://entreprises.exemple"], ["ENTREPRISE", ""], ["CLE_SITE", ""],
      ["SECRET_SITE", ""], ["VERSION_SITE", "0"], ["SECRETS_VISITEUR", "{}"], ["SECRETS_VISITEUR", '{"1":"court"}'], ["SECRETS_VISITEUR", `{"x":"${"u".repeat(32)}"}`], ["SECRETS_VISITEUR", ""], ["SECRET_COMPTES", "court"],
    ];
    for (const [nom, v] of faux) expect(() => lireConfig({ ...REGLAGES_SITE_EXEMPLE, [nom]: v }), `${nom}=${v}`).toThrow(nom);
    for (const nom of Object.keys(REGLAGES_SITE_EXEMPLE)) expect(() => lireConfig({ ...REGLAGES_SITE_EXEMPLE, [nom]: undefined }), nom).toThrow(nom);
  });
});
