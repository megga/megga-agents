// Ce que le serveur d'exemple d'un site refuse : un cookie que le navigateur s'est donné, une preuve qui n'en est pas une, une adresse
// inventée, une vague, un appel d'ailleurs, un corps qui demande plus que son dû.

import { createHmac } from "node:crypto";
import { env } from "cloudflare:test";
import { describe, expect, it } from "vitest";
import { adresseDe } from "../../entreprises/site-exemple/adresse";
import { LIMITES } from "../../entreprises/site-exemple/config";
import { CORPS_MAX } from "../../entreprises/site-exemple/serveur";
import { DEBITS } from "../../entreprises/src/canaux/site";
import { rang } from "./equipe";
import { type Json, MINUTE } from "./outils";
import { adresseNeuve, ALERTE, CONTACT, dit, HOTE, Navigateur, nomCookie, nommer, ORIGINE, refuse, site, type Site } from "./site-exemple";

const JOUR = 24 * 60 * MINUTE;
const b64 = (b: Buffer | Uint8Array) => Buffer.from(b).toString("base64url");
/** Un cookie signé comme le serveur le signe : ce que peut celui qui tient le secret. */
const signer = (secret: string, charge: string) => `${nomCookie}=${charge}.${b64(createHmac("sha256", secret).update(`megga-site-visiteur-v1\n${charge}`).digest())}`;
const identifiant = () => b64(crypto.getRandomValues(new Uint8Array(32)));
const secretDe = (s: Site, v = 1) => s.config.secretsVisiteur.get(v)!;
/** Les noms des compteurs que le serveur emploie, à partir de maintenant. */
function suivreComptes(s: Site): string[] {
  const noms: string[] = [];
  s.comptes = { getByName: (nom: string) => (noms.push(nom), env.COMPTEURS_SITE_ESSAI.getByName(nom)) };
  return noms;
}

describe("le cookie du visiteur", () => {
  it("forgé, modifié, doublé, ou écrit par le navigateur : aucune écriture, aucune lecture, rien ne part", async () => {
    const s = await site();
    const n = await s.ouvert();
    const bon = n.cookie!;
    const charge = bon.slice(nomCookie.length + 1);
    const [v, etat, le, id, mac] = charge.split(".");
    const change = (x: string) => (x[0] === "A" ? "B" : "A") + x.slice(1);
    const faux = [
      null, "", `${nomCookie}=`, `${nomCookie}=${identifiant()}`, `${nomCookie}=${id}`, `visiteur=${charge}`,
      `${nomCookie}=${[v, etat, le, change(id), mac].join(".")}`, `${nomCookie}=${[v, etat, le, identifiant(), mac].join(".")}`, `${nomCookie}=${[v, "c", le, id, mac].join(".")}`,
      `${nomCookie}=${[v, etat, Number(le) + 1, id, mac].join(".")}`, `${nomCookie}=${[v, etat, le, id, change(mac)].join(".")}`, `${nomCookie}=${[v, etat, le, id, ""].join(".")}`,
      `${nomCookie}=${[v, etat, le, id].join(".")}`, `${nomCookie}=${["2", etat, le, id, mac].join(".")}`, `${bon}; ${nomCookie}=${charge}`, `${bon}; ${bon}`,
      signer("un-autre-secret-que-le-navigateur-invente", [v, etat, le, id].join(".")), signer("", [v, etat, le, id].join(".")),
      // Signés du bon secret, mais d'une autre forme que celle du serveur.
      signer(secretDe(s), `1.n.${s.q.heure}.court`), signer(secretDe(s), `1.x.${s.q.heure}.${id}`),
    ];
    for (const cookie of faux) {
      s.q.heure += MINUTE;
      for (const r of [await n.ecrire(ALERTE, {}, { cookie }), await n.lire({}, { cookie })]) expect(dit(r), String(cookie)).toEqual(refuse(401, "visiteur"));
    }
    expect(s.sorties).toEqual([]);
    expect((await n.ecrire("Bonjour", {}, { cookie: `a=1; ${bon}; b=2` })).statut).toBe(200);
  });

  it("daté du futur ou expiré, il est refusé, même bien signé", async () => {
    const s = await site();
    const n = s.navigateur();
    const date = (le: number) => signer(secretDe(s), `1.c.${le}.${identifiant()}`);
    const attendus: [number, number][] = [[s.q.heure, 200], [s.q.heure + 30_000, 200], [s.q.heure + 2 * MINUTE, 401], [s.q.heure + 365 * JOUR, 401], [s.q.heure - 30 * JOUR + 1_000, 200], [s.q.heure - 30 * JOUR, 401], [0, 401]];
    for (const [le, statut] of attendus) expect((await n.lire({}, { cookie: date(le) })).statut, String(le - s.q.heure)).toBe(statut);
  });

  it("le secret tourne : l'ancien vaut tant qu'il est tenu, le neuf signe ; retiré, ses cookies tombent", async () => {
    const s = await site();
    const n = await s.ouvert();
    s.config.secretsVisiteur = new Map([[1, secretDe(s)], [2, "le-secret-suivant-des-visiteurs-du-site"]]);
    const avant = n.cookie;
    expect((await n.lire()).statut).toBe(200);
    const neuf = await s.ouvert();
    expect(neuf.cookie).toMatch(new RegExp(`^${nomCookie}=2\\.`));
    s.config.secretsVisiteur = new Map([[2, secretDe(s, 2)]]);
    expect([(await neuf.lire()).statut, dit(await n.lire({}, { cookie: avant }))]).toEqual([200, refuse(401, "visiteur")]);
  });

  it("un identifiant a 256 bits tirés au hasard, et rouvrir garde le sien sans nouvelle preuve", async () => {
    const s = await site();
    const n = await s.ouvert();
    const [cookie, id] = [n.cookie, n.id];
    expect(Buffer.from(id, "base64url").length).toBe(32);
    const r = await n.ouvrir({ preuve: undefined });
    expect([dit(r), r.entetes.get("set-cookie"), n.cookie, s.preuve.vues.length]).toEqual([{ statut: 200, corps: { ouvert: true } }, null, cookie, 1]);
    expect((await s.ouvert()).id).not.toBe(id);
  });
});

describe("la preuve", () => {
  it("absente, fausse, expirée, d'un autre site ou déjà servie : aucun visiteur", async () => {
    const s = await site();
    const autre = `${s.preuveNeuve()}x`;
    const fausses = [undefined, null, "", 12, "x", autre, "a".repeat(5_000), s.preuveNeuve("faux.exemple"), s.preuveNeuve(`${HOTE}.faux.exemple`), s.preuve.emettre(HOTE, s.q.heure), s.preuve.emettre(HOTE, s.q.heure - 1), s.preuve.emettre(HOTE, undefined as never)];
    for (const preuve of fausses) {
      const n = s.navigateur();
      expect(dit(await n.ouvrir({ preuve })), String(preuve)).toEqual(refuse(403, "preuve"));
      expect(n.cookie).toBeNull();
    }
    // Une preuve démesurée n'est pas transmise au service.
    expect(s.preuve.vues.filter((p) => p.length > 4_096)).toEqual([]);
    const bonne = s.preuveNeuve();
    expect((await s.navigateur().ouvrir({ preuve: bonne })).statut).toBe(200);
    for (const encore of [bonne, ` ${bonne}`, `${bonne}\n`]) expect(dit(await s.navigateur().ouvrir({ preuve: encore }))).toEqual(refuse(403, "preuve"));
  });

  it("présentée dix fois ensemble, de dix adresses, elle sert une fois ; et encore jamais, tant qu'elle se vérifie", async () => {
    const s = await site();
    const preuve = s.preuveNeuve();
    const r = await Promise.all(Array.from({ length: 10 }, () => s.navigateur().ouvrir({ preuve })));
    expect(r.filter((x) => x.statut === 200).length).toBe(1);
    s.q.heure += 5 * MINUTE - 1;
    expect(dit(await s.navigateur().ouvrir({ preuve }))).toEqual(refuse(403, "preuve"));
  });

  it("son service en panne ou muet : aucun visiteur neuf, et un visiteur connu continue", async () => {
    const s = await site({ delais: { preuve: 50 } });
    const connu = await s.ouvert();
    for (const panne of ["echoue", "muette"] as const) {
      s.preuve.panne = panne;
      const n = s.navigateur();
      expect(dit(await n.ouvrir())).toEqual(refuse(503, "preuve_indisponible"));
      expect(n.cookie).toBeNull();
      expect([(await connu.ecrire(ALERTE)).statut, (await connu.ouvrir()).statut]).toEqual([200, 200]);
    }
  });
});

describe("l'adresse", () => {
  const de = (ip: string | null, plus: Record<string, string> = {}) => adresseDe(new Headers({ ...plus, ...(ip === null ? {} : { "cf-connecting-ip": ip }) }));
  it("se lit dans le seul en-tête de l'hébergeur ; sans elle, ou illisible, l'appel est refusé", async () => {
    const listes = { "x-forwarded-for": "203.0.113.1", "x-real-ip": "203.0.113.1", "true-client-ip": "203.0.113.1", forwarded: "for=203.0.113.1", "cf-connecting-ipv6": "2001:db8::1" };
    expect([de(null, listes), de("198.51.100.4", listes)]).toEqual([null, "198.51.100.4"]);
    for (const ip of ["", "x", "1.2.3", "1.2.3.256", "01.2.3.4", "1.2.3.4, 5.6.7.8", "1.2.3.4:80", "[::1]", "::1]/x[", "fe80::1%eth0", "12345::", ":::"]) expect(de(ip), ip).toBeNull();
    const s = await site();
    const n = await s.ouvert();
    for (const adresse of [null, "inconnue"]) for (const r of [await n.ecrire(ALERTE, {}, { adresse, entetes: listes }), await s.navigateur().ouvrir({ adresse, entetes: listes })]) expect(dit(r)).toEqual(refuse(403, "adresse"));
    expect(s.sorties).toEqual([]);
  });

  it("une IPv6 compte par son préfixe /64, quelle que soit son écriture ; une IPv4 portée par une IPv6 est cette IPv4", () => {
    const meme = ["2001:db8:0:1::1", "2001:DB8:0:1:ffff:ffff:ffff:ffff", "2001:0db8:0000:0001:0:0:0:9", "2001:db8:0:1:a:b:1.2.3.4"].map((ip) => de(ip));
    expect(new Set(meme)).toEqual(new Set(["2001:db8:0:1"]));
    expect([de("2001:db8:0:2::1"), de("2001:db8::1")]).toEqual(["2001:db8:0:2", "2001:db8:0:0"]);
    expect(["::ffff:198.51.100.4", "::ffff:c633:6404", "64:ff9b::198.51.100.4"].map((ip) => de(ip))).toEqual(Array(3).fill("198.51.100.4"));
  });

  it("changer d'en-tête, ou d'adresse dans son /64, ne rend pas une part neuve ; le /64 voisin a la sienne", async () => {
    const s = await site();
    const essayer = (i: number, adresse: string) => s.navigateur(adresse).ouvrir({ entetes: { "x-forwarded-for": `203.0.113.${i}`, "x-real-ip": `203.0.113.${i}` } });
    for (const prefixe of ["2001:db8:1:1", "198.51.100.20"]) {
      const adresse = (i: number) => (prefixe.includes(":") ? `${prefixe}:${i}:${i}:${i}:${i}` : prefixe);
      for (let i = 1; i <= LIMITES.adresse.ouvertures; i++) expect((await essayer(i, adresse(i))).statut, `${prefixe} ${i}`).toBe(200);
      expect(dit(await essayer(99, adresse(99)))).toEqual(refuse(429, "trop_vite"));
    }
    expect((await essayer(1, "2001:db8:1:2::1")).statut).toBe(200);
  });

  it("n'est gardée nulle part en clair, et son compte s'efface à la fin de sa minute", async () => {
    const s = await site();
    const adresse = "198.51.100.33";
    const n = await s.ouvert(adresse);
    await n.ecrire("Bonjour");
    const noms = suivreComptes(s);
    await n.ecrire("Encore");
    expect(noms.length).toBe(3);
    const fin = (Math.floor(s.q.heure / MINUTE) + 1) * MINUTE;
    for (const nom of noms) {
      expect(nom).toMatch(/^[0-9a-f]{64}$/);
      const c = env.COMPTEURS_SITE_ESSAI.getByName(nom);
      const { garde, alarme } = await c.essaiGarde();
      expect([garde.length, alarme]).toEqual([1, fin]);
      for (const secret of [adresse, n.id]) expect(JSON.stringify(garde)).not.toContain(secret);
      await c.essaiAlarme();
      expect((await c.essaiGarde()).garde).toEqual([]);
    }
    // Un autre secret, d'autres noms : sans lui, une adresse ne se retrouve pas en essayant toutes les autres.
    expect(noms).not.toContain(createHmac("sha256", "").update(`adresse:${adresse}`).digest("hex"));
  });
});

describe("le compteur", () => {
  it("compte tout ou rien, garde sa fenêtre quand une horloge retarde, et repart de zéro à la suivante", async () => {
    const c = env.COMPTEURS_SITE_ESSAI.getByName(identifiant());
    const t = Math.floor(Date.now() / MINUTE) * MINUTE + JOUR;
    const compter = (maxima: Record<string, number>, maintenant: number) => c.compter(maxima, maintenant, (Math.floor(maintenant / MINUTE) + 1) * MINUTE);
    expect([await compter({ a: 2 }, t), await compter({ a: 2, b: 0 }, t), await compter({ a: 2, b: 1 }, t), await compter({ a: 2 }, t)]).toEqual([true, false, true, false]);
    // Une horloge en retard d'une minute ne rend pas une part neuve ; la minute d'après, si.
    expect([await compter({ a: 2 }, t - 1), await compter({ a: 2 }, t), await compter({ a: 2 }, t + MINUTE - 1), await compter({ a: 2 }, t + MINUTE)]).toEqual([false, false, false, true]);
    expect((await c.essaiGarde()).alarme).toBe(t + 2 * MINUTE);
  });

  it("cent appels ensemble : pas un de plus que le maximum", async () => {
    const c = env.COMPTEURS_SITE_ESSAI.getByName(identifiant());
    const r = await Promise.all(Array.from({ length: 100 }, () => c.compter({ a: 7 }, Date.now(), Date.now() + JOUR)));
    expect(r.filter(Boolean).length).toBe(7);
  });
});

describe("les limites", () => {
  it("tiennent sous celles de la plateforme, et une adresse n'a qu'une part de l'ensemble", () => {
    const { adresse, visiteur, ensemble, recents } = LIMITES;
    expect(ensemble.appels).toBeLessThan(600);
    expect(ensemble.messages).toBeLessThan(DEBITS.messagesEntreprise);
    expect(ensemble.visiteurs).toBeLessThan(DEBITS.personnesNeuves);
    expect([visiteur.messages, visiteur.appels <= DEBITS.appelsPersonne]).toEqual([DEBITS.messagesPersonne, true]);
    for (const k of ["appels", "messages"] as const) expect([recents[k] < ensemble[k], adresse[k] * 3 <= ensemble[k], visiteur[k] < adresse[k]]).toEqual([true, true, true]);
    expect(adresse.visiteurs * 3).toBeLessThan(ensemble.visiteurs);
  });

  it("un bureau derrière une adresse : cinq personnes ouvrent, écrivent et lisent dans la même minute", async () => {
    const s = await site();
    const bureau = adresseNeuve();
    for (let i = 0; i < 5; i++) {
      const n = await s.ouvert(bureau);
      for (let k = 0; k < 4; k++) expect([(await n.ecrire("Bonjour")).statut, (await n.lire()).statut], `${i} ${k}`).toEqual([200, 200]);
    }
  });

  it("une vague d'une adresse s'arrête à sa part, sans rien envoyer de plus ; un visiteur connu écrit encore, et la minute d'après aussi", async () => {
    const s = await site();
    const connu = await s.ancien();
    const vague = adresseNeuve();
    const siens = await Promise.all(Array.from({ length: LIMITES.adresse.ouvertures }, () => s.ouvert(vague)));
    s.sorties.length = 0;
    const r = await Promise.all(Array.from({ length: 60 }, (_, i) => siens[i % siens.length].ecrire("vague")));
    expect(r.filter((x) => x.statut === 200).length).toBe(LIMITES.adresse.visiteurs);
    for (let i = 0; i < LIMITES.adresse.messages; i++) await siens[i % siens.length].ecrire("vague");
    expect(s.sorties.length).toBeLessThanOrEqual(LIMITES.adresse.messages);
    for (let i = 0; i < LIMITES.adresse.appels; i++) await siens[i % siens.length].lire();
    expect(s.sorties.length).toBeLessThanOrEqual(LIMITES.adresse.appels);
    const refusee = await siens[0].ecrire(ALERTE);
    expect([dit(refusee), refusee.entetes.get("retry-after")]).toEqual([refuse(429, "trop_vite"), "60"]);
    expect((await connu.ecrire(ALERTE)).statut).toBe(200);
    s.q.heure += MINUTE;
    expect((await siens[0].lire()).statut).toBe(200);
  }, 60_000);

  it("une vague de beaucoup d'adresses : les visiteurs neufs s'arrêtent à leur part, les connus écrivent et lisent encore", async () => {
    const s = await site();
    const connus = [await s.ancien()];
    connus.push(await s.ancien());
    const foule = await Promise.all(Array.from({ length: 40 }, () => s.ouvert()));
    const premiers = await Promise.all(foule.map((n) => n.ecrire("vague")));
    expect(premiers.filter((r) => r.statut === 200).length).toBe(LIMITES.ensemble.visiteurs);
    const entres = foule.filter((_, i) => premiers[i].statut === 200);
    const suite = await Promise.all(Array.from({ length: 5 }, () => entres.map((n) => n.ecrire("vague"))).flat());
    expect(suite.filter((r) => r.statut === 200).length).toBe(LIMITES.recents.messages - LIMITES.ensemble.visiteurs);
    for (const c of connus) expect((await c.ecrire(ALERTE)).statut).toBe(200);
    const lus = await Promise.all(entres.flatMap((n) => Array.from({ length: 30 }, () => n.lire())));
    expect(lus.filter((r) => r.statut === 200).length).toBe(LIMITES.recents.appels - LIMITES.recents.messages);
    for (const c of connus) expect([(await c.lire()).statut, (await c.ecrire(ALERTE)).statut]).toEqual([200, 200]);
  }, 60_000);

  it("l'ensemble s'arrête avant la plateforme, même venu de visiteurs connus", async () => {
    const s = await site();
    s.aLaPlace = () => new Response(JSON.stringify({ messages: [], rang: rang(1), en_cours: false }));
    const connus = Array.from({ length: 30 }, () => Object.assign(new Navigateur(s), { cookie: signer(secretDe(s), `1.c.${s.q.heure - JOUR}.${identifiant()}`) }));
    const r = await Promise.all(connus.flatMap((n) => Array.from({ length: 8 }, () => n.ecrire("vague"))));
    expect([r.filter((x) => x.statut === 200).length, s.sorties.length]).toEqual([LIMITES.ensemble.messages, LIMITES.ensemble.messages]);
    const l = await Promise.all(connus.flatMap((n) => Array.from({ length: 20 }, () => n.lire())));
    expect([l.filter((x) => x.statut === 200).length, s.sorties.length]).toEqual([LIMITES.ensemble.appels - LIMITES.ensemble.messages, LIMITES.ensemble.appels]);
  }, 60_000);

  it("un visiteur qui change d'adresse à chaque appel n'a que la part d'un visiteur", async () => {
    const s = await site();
    const n = await s.ancien();
    s.sorties.length = 0;
    const ecrits = await Promise.all(Array.from({ length: 20 }, () => n.ecrire("vague", {}, { adresse: adresseNeuve() })));
    expect(ecrits.filter((r) => r.statut === 200).length).toBe(LIMITES.visiteur.messages);
    await Promise.all(Array.from({ length: 60 }, () => n.lire({}, { adresse: adresseNeuve() })));
    expect(s.sorties.length).toBe(LIMITES.visiteur.appels);
  });

  it("des cookies gardés en réserve, jamais employés, ne comptent pas pour des visiteurs connus", async () => {
    const s = await site();
    const reserve = await Promise.all(Array.from({ length: 30 }, () => s.ouvert()));
    s.q.heure += 20 * MINUTE;
    const r = await Promise.all(reserve.map((n) => n.ecrire("vague")));
    expect(r.filter((x) => x.statut === 200).length).toBe(LIMITES.ensemble.visiteurs);
    // Leurs lectures non plus : elles s'arrêtent à la part des récents.
    s.q.heure += MINUTE;
    s.aLaPlace = () => new Response(JSON.stringify({ messages: [], rang: rang(1), en_cours: false }));
    const jamais = reserve.filter((_, i) => r[i].statut !== 200);
    jamais.push(...(await Promise.all(Array.from({ length: 10 }, () => s.ouvert()))));
    s.q.heure += 20 * MINUTE;
    const lus = await Promise.all(jamais.flatMap((n) => Array.from({ length: LIMITES.visiteur.appels }, () => n.lire())));
    expect(lus.filter((x) => x.statut === 200).length).toBe(LIMITES.recents.appels);
  }, 60_000);

  it("sans preuve ni cookie, une vague n'atteint ni l'ensemble ni la plateforme", async () => {
    const s = await site();
    const noms = suivreComptes(s);
    const adresse = adresseNeuve();
    for (let i = 0; i < 5; i++) await s.navigateur(adresse).ouvrir({ preuve: "x" });
    for (let i = 0; i < 5; i++) await s.navigateur(adresse).ecrire("x");
    expect([new Set(noms).size, s.sorties]).toEqual([1, []]);
  });
});

describe("un appel d'ailleurs", () => {
  it("d'une autre origine ou sans origine : refusé, sans rien compter ni envoyer, et aucune page ne peut le lire", async () => {
    const s = await site();
    const n = await s.ouvert();
    for (const origine of [null, "", "null", "https://faux.exemple", `${ORIGINE}.faux.exemple`, ORIGINE.replace("https", "http"), `${ORIGINE}:8443`, ORIGINE.toUpperCase(), "https://agence-tilleul.exemple"]) {
      const r = await n.ecrire("x", {}, { origine, entetes: { referer: `${ORIGINE}/` } });
      expect(dit(r), String(origine)).toEqual(refuse(403, "origine"));
      expect([...r.entetes.keys()].filter((k) => k.startsWith("access-control"))).toEqual([]);
    }
    expect(s.sorties).toEqual([]);
    expect(dit(await n.ecrire("x", {}, { methode: "GET" }))).toMatchObject({ statut: 404 });
    expect((await s.demander("/conversation/ecrire", null, { methode: "OPTIONS", origine: "https://faux.exemple" })).statut).toBe(404);
  });

  it("un autre type que JSON, comme celui d'un formulaire : refusé", async () => {
    const s = await site();
    const n = await s.ouvert();
    for (const type of [null, "text/plain", "text/plain; application/json", "application/x-www-form-urlencoded", "multipart/form-data", "application/json-seq"]) expect(dit(await n.ecrire("x", {}, { type })), String(type)).toEqual(refuse(415, "type"));
    expect((await n.ecrire("x", {}, { type: "Application/JSON; charset=utf-8" })).statut).toBe(200);
  });
});

describe("le corps", () => {
  it("trop grand, même annoncé petit ou sans annonce : sa lecture s'arrête, et il est refusé", async () => {
    const s = await site();
    const n = await s.ouvert();
    let lus = 0;
    let arrete = false;
    const flot = () => new ReadableStream({
      pull(c) {
        lus++;
        c.enqueue(new TextEncoder().encode(" ".repeat(1_024)));
      },
      cancel: () => void (arrete = true),
    });
    for (const entetes of [{ "content-length": "10" }, {}] as Record<string, string>[]) {
      [lus, arrete] = [0, false];
      expect(dit(await n.envoyer("/conversation/ecrire", flot(), { entetes }))).toEqual(refuse(413, "trop_grand"));
      expect([lus <= CORPS_MAX / 1_024 + 3, arrete]).toEqual([true, true]);
    }
    expect(s.sorties).toEqual([]);
  });

  it("le navigateur ne choisit ni la personne, ni l'adresse appelée, ni la portée, ni l'attente : un champ inconnu est refusé", async () => {
    const s = await site();
    const [n, autre] = [await s.ouvert(), await s.ouvert()];
    for (const champ of ["personne", "chemin", "canal", "portee", "plateforme", "url", "attendre", "cle", "visiteur", "__proto__"]) {
      s.q.heure += MINUTE;
      const plus = `"${champ}":"${autre.id}"`;
      expect(dit(await n.envoyer("/conversation/ecrire", `{"message":"${nommer()}","texte":"x",${plus}}`)), champ).toEqual(refuse(400, "corps"));
      expect(dit(await n.envoyer("/conversation/lire", `{${plus}}`)), champ).toEqual(refuse(400, "corps"));
      expect(dit(await s.navigateur().envoyer("/conversation/ouvrir", `{${plus},"preuve":"x"}`)), champ).toEqual(refuse(400, "corps"));
    }
    expect(s.sorties).toEqual([]);
    // Ce qui part ne vient que du cookie et des réglages.
    await n.ecrire("x", {}, { entetes: { "megga-enveloppe": "x", authorization: "Bearer x" } });
    const { entetes, corps, chemin } = s.sorties[0];
    const enveloppe = JSON.parse(Buffer.from(entetes.get("megga-enveloppe")!, "base64url").toString()) as Json;
    expect(enveloppe).toMatchObject({ chemin: "/v1/site/ecrire", portee: "site", canal: "site", personne: n.id, destinataire: s.q.id });
    expect([chemin, Object.keys(corps).sort(), [...entetes.keys()].sort()]).toEqual(["/v1/site/ecrire", ["message", "texte"], ["authorization", "content-type", "megga-enveloppe", "megga-signature"]]);
  });

  it("mal formé, il est refusé avant d'atteindre la plateforme", async () => {
    const s = await site();
    const n = await s.ouvert();
    for (const corps of ["", "{", "[]", "null", "12", '"x"']) expect(dit(await n.envoyer("/conversation/lire", corps)), corps).toEqual(refuse(400, "corps"));
    for (const message of [undefined, 12, "court", "x".repeat(65), "message/000000000001", "méssage-00000000001"]) expect(dit(await n.envoyer("/conversation/ecrire", { message, texte: "x" })), String(message)).toEqual(refuse(400, "corps"));
    for (const depuis of ["3", 3, [], { numero: 1 }, { epoque: 1, numero: -1 }, { epoque: 1, numero: 1.5 }, { epoque: 1, numero: 1, personne: "x" }]) expect(dit(await n.lire({ depuis })), JSON.stringify(depuis)).toEqual(refuse(400, "corps"));
    const invalide = new ReadableStream({ start: (c) => (c.enqueue(new Uint8Array([0x7b, 0x22, 0xff, 0x22, 0x3a, 0x31, 0x7d])), c.close()) });
    expect(dit(await n.envoyer("/conversation/lire", invalide))).toEqual(refuse(400, "corps"));
    expect([s.sorties, CONTACT.length > 0]).toEqual([[], true]);
  });
});
