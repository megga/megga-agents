// L'anonymisation des relevés (outils/anonymisation.mjs) : aucune valeur d'une réponse ne ressort, la sortie est stable, la
// structure reste. Ces essais passent avant tout appel réel : releve-structures.mjs les relance avant son premier appel. Aucun
// réseau ; des réponses simulées pleines de marqueurs (le préfixe « zqx » ne figure dans aucune valeur fabriquée).
import assert from "node:assert/strict";
import { test } from "node:test";
import {
  BORNES,
  CLES_COURANTES,
  ErreurAnonymisation,
  ErreurForme,
  EXEMPLES_CHAINE,
  anonymiser,
  autoControle,
  cleAutorisee,
  classeChaine,
  cleSuspecte,
  clesFabriquees,
  estAnonymise,
  fusionner,
  nomsDePropriete,
  verifierForme,
} from "./anonymisation.mjs";
import { PARTS, verifierLineaire } from "./lineaire.mjs";

/** Une forme rendue sous la forme où elle s'écrit dans le fichier. */
const plat = (n) => JSON.parse(JSON.stringify(n));
/** Les noms de champs que les essais font passer pour ceux du schéma de l'outil (la liste fermée en plus de CLES_COURANTES). */
const CLES_TEST = new Set(["a", "b", "c", "j", "k", "m", "n", "s", "x", "y", "z", "nul", "ok", "vide", "addr", "geo", "lat", "lng", "sub", "sous", "courriel", "totalAmount", "inconnu"]);
const sortie = (v, cles = CLES_TEST) => JSON.stringify(anonymiser(v, { cles }));
const forme = (v, cles = CLES_TEST) => plat(anonymiser(v, { cles }));

test("aucune valeur fabriquée ne porte le préfixe des marqueurs d'essai", () => {
  for (const v of Object.values(EXEMPLES_CHAINE)) assert.ok(!v.toLowerCase().includes("zqx"));
});

test("les scalaires : un nombre fabriqué du même genre, true, null, la chaîne vide", () => {
  assert.deepEqual(forme(7340291), { t: "entier", exemple: 42 });
  assert.deepEqual(forme(-3), { t: "entier", exemple: 42 });
  assert.deepEqual(forme(8801.25), { t: "decimal", exemple: 4.5 });
  assert.deepEqual(forme(false), { t: "booleen", exemple: true });
  assert.deepEqual(forme(null), { t: "null" });
  assert.deepEqual(forme(""), { t: "chaine", classe: "vide", exemple: "" });
});

test("les chaînes : une classe, et la valeur fabriquée de la classe, jamais celle de la chaîne", () => {
  const cas = {
    "jean.dupont@exemple-reel.ch": "email",
    "https://reel.example.org/a?b=c": "url",
    "www.reel.example.org": "url",
    "3f2504e0-4f89-41d3-9a0c-0305e82c3301": "uuid",
    "2024-02-29T10:11:12.123+01:00": "date_heure",
    "2024-02-29": "date",
    "00481516": "entier_chaine",
    "-12": "entier_chaine",
    "1234,56": "decimal_chaine",
    "+999 12 345 67 89": "telephone",
    TRUE: "booleen_chaine",
    // Assemblée à l'exécution : la forme d'une clé de paiement, sans en écrire une dans le dépôt.
    [["sk", "live", "4eC39HqLyjWDarjtT1zdp7dc"].join("_")]: "identifiant",
    "eyJhbGciOiJIUzI1NiJ9.e30.abc123": "identifiant",
    "Bonjour Jean, voici votre facture": "texte",
    Internationalisation: "texte",
    "": "vide",
  };
  for (const [valeur, classe] of Object.entries(cas)) {
    assert.equal(classeChaine(valeur), classe, valeur);
    const f = forme(valeur);
    assert.deepEqual(f, { t: "chaine", classe, exemple: EXEMPLES_CHAINE[classe] });
    if (valeur !== "") assert.ok(!JSON.stringify(f).includes(valeur) || valeur === EXEMPLES_CHAINE[classe]);
  }
});

test("une chaîne très longue, du texte à une seule ligne ou de l'unicode : du texte, sans rien de la chaîne", () => {
  const longue = `zqxlong${"é".repeat(1_000_000)}`;
  assert.deepEqual(forme(longue), { t: "chaine", classe: "texte", exemple: "Texte d'exemple" });
  assert.deepEqual(forme(`${"a".repeat(5000)}@${"b".repeat(5000)}.com`), { t: "chaine", classe: "texte", exemple: "Texte d'exemple" });
  for (const s of ["zqx 😀 émoji", "zqx‮RTL​zéro", "é́zqx", "zqx\u0000nul", "zqx\n\tligne"]) assert.ok(!sortie({ a: s, [s]: s }).includes("zqx"));
});

test("la structure d'un enregistrement : ses clés, ses types, ses imbrications", () => {
  const f = forme({ id: "a1b2c3d4e5f6", name: "Jean", n: 3, x: 1.5, ok: false, nul: null, vide: "", tags: ["a", "b"], addr: { city: "Paris", geo: { lat: 1.5, lng: 2.5 } } });
  assert.deepEqual(Object.keys(f.champs), ["addr", "id", "n", "name", "nul", "ok", "tags", "vide", "x"]);
  assert.equal(f.champs.id.classe, "identifiant");
  assert.equal(f.champs.n.t, "entier");
  assert.equal(f.champs.x.t, "decimal");
  assert.equal(f.champs.ok.t, "booleen");
  assert.equal(f.champs.nul.t, "null");
  assert.deepEqual(f.champs.tags, { t: "tableau", element: { t: "chaine", classe: "texte", exemple: "Texte d'exemple" } });
  assert.deepEqual(Object.keys(f.champs.addr.champs.geo.champs), ["lat", "lng"]);
  assert.equal(f.champs.addr.champs.geo.champs.lat.t, "decimal");
});

test("la liste fermée des noms de champs courants : cent au plus, en minuscules, sans doublon", () => {
  assert.ok(CLES_COURANTES.length <= 100);
  assert.equal(new Set(CLES_COURANTES).size, CLES_COURANTES.length);
  for (const k of CLES_COURANTES) assert.match(k, /^[a-z0-9_]+$/);
  assert.ok(CLES_COURANTES.includes("id") && CLES_COURANTES.includes("next_cursor"));
});

test("une clé n'est gardée que si elle est dans la liste fermée : les noms du schéma ou CLES_COURANTES", () => {
  for (const k of ["id", "ID", "Name", "created_at", "next_cursor", "Items"]) assert.equal(cleAutorisee(k, undefined), true, k);
  const hors = ["alice", "bob", "Dupont", "jean.dupont", "acme-sa.ch", "PROJ-123", "U123ABC", "Clients_VIP", "hunter2pass", "Prénom du client", "", "__proto__", "constructor", "alice.martin@exemple-reel.ch", "3f2504e0-4f89-41d3-9a0c-0305e82c3301", "12345", "cus_Nf3kLm9xYz", "x".repeat(65)];
  for (const k of hors) assert.equal(cleAutorisee(k, undefined), false, k);
  assert.equal(cleAutorisee("hubspot_owner", new Set(["hubspot_owner"])), true);
  assert.equal(cleAutorisee("hubspot_owner", new Set(["autre"])), false);
  assert.equal(cleAutorisee("__proto__", new Set(["__proto__"])), false);
  // L'heuristique de forme ne sert qu'à écarter des noms de schéma.
  for (const k of ["first_name", "firstName", "hs_timestamp", "@odata.context", "content-type", "$ref", "sha256", "createdAt", "lastModifiedDateTime"]) assert.equal(cleSuspecte(k), false, k);
  for (const k of ["alice.martin@exemple-reel.ch", "3f2504e0-4f89-41d3-9a0c-0305e82c3301", "12345", "2024-01-01", "cus_Nf3kLm9xYz", "a b", "", "ABCDEF012345", "001xx000003DGb2AAG"]) assert.equal(cleSuspecte(k), true, k);
});

test("les attaques sur les clés : des noms, des domaines, des libellés, un mot de passe : aucune ne ressort, et l'objet devient un dictionnaire", () => {
  const cas = [
    { alice: { id: 1 }, bob: { id: 2, role: "x" } },
    { total: 2, Dupont: { a: 1 }, Martin: { a: 1 } },
    { "jean.dupont": 3, total: 1 },
    { sites: { "acme-sa.ch": { clicks: 3 }, "boutique.ch": { clicks: 4, x: 1 } } },
    { "PROJ-123": "Fix", "PROJ-124": "Bug" },
    { U123ABC: "x", n: 2 },
    { labels: { Inbox: 3, Clients_VIP: 5, Facture_Garage_Martin: 1 } },
    { hunter2pass: 1, ok: true },
    { users: { Dupont: "actif", Martin: "inactif" } },
    { owners: { Tania: { id: "x" } } },
    { Alice: 1, total: 2 },
    { ab: "ab", x: 1 },
  ];
  const interdits = ["alice", "bob", "dupont", "martin", "jean", "acme", "boutique", "proj", "u123", "inbox", "vip", "garage", "hunter", "tania", "ab\""];
  for (const v of cas) {
    const s = sortie(v, new Set()).toLowerCase();
    for (const m of interdits) assert.ok(!s.includes(m), `${JSON.stringify(v)} : « ${m} » ressort`);
    assert.doesNotThrow(() => verifierForme(plat(anonymiser(v))));
  }
  const f = forme({ total: 2, Dupont: { a: 1 }, Martin: { a: 1 } }, new Set());
  assert.equal(f.t, "dictionnaire");
  assert.equal(forme({ id: 1, name: "x" }, new Set()).t, "objet");
});

test("les clés du schéma de l'outil sont gardées ; une seule clé hors liste fait de l'objet un dictionnaire, et elle est comptée", () => {
  const v = { id: 1, champ_perso: "x", total: 2 };
  const sans = anonymiser(v);
  assert.equal(plat(sans).t, "dictionnaire");
  assert.equal(clesFabriquees(sans), 1);
  const avec = anonymiser(v, { cles: new Set(["champ_perso"]) });
  assert.deepEqual(Object.keys(plat(avec).champs), ["champ_perso", "id", "total"]);
  assert.equal(clesFabriquees(avec), 0);
  // Les clés comptées le sont à chaque objet, dans les tableaux aussi.
  assert.equal(clesFabriquees(anonymiser({ items: [{ zz: 1, id: 2 }, { yy: 3 }, { id: 4 }] })), 2);
  assert.equal(clesFabriquees(anonymiser(1)), 0);
  assert.equal(clesFabriquees({}), 0);
  assert.deepEqual([...nomsDePropriete({ properties: { a: { properties: { b: {} } }, c: { items: { properties: { d: {} } } }, e: { anyOf: [{ properties: { f: {} } }] } } })].sort(), ["a", "b", "c", "d", "e", "f"]);
});

test("un tableau : un seul élément type, l'union des clés, un champ absent ailleurs facultatif", () => {
  const f = forme([{ id: "a", x: 1 }, { id: "b", y: "s" }, { id: "c", x: 2, z: null }]);
  assert.equal(f.t, "tableau");
  assert.deepEqual(Object.keys(f.element.champs), ["id", "x", "y", "z"]);
  assert.equal(f.element.champs.id.facultatif, undefined);
  for (const k of ["x", "y", "z"]) assert.equal(f.element.champs[k].facultatif, true, k);
  assert.deepEqual(forme([]), { t: "tableau", element: null });
  assert.deepEqual(forme([[], [1]]), { t: "tableau", element: { t: "tableau", element: { t: "entier", exemple: 42 } } });
});

test("des types différents dans un tableau : une union, dans un ordre fixe ; un nul et une chaîne : une union", () => {
  const u = forme([1, "a", 1.5, null, true, "b", { k: 1 }, [2]]);
  assert.deepEqual(
    u.element.formes.map((x) => x.t),
    ["null", "booleen", "entier", "decimal", "chaine", "objet", "tableau"],
  );
  assert.equal(forme(["a", null]).element.t, "union");
  assert.equal(forme(["a", "b"]).element.t, "chaine");
  assert.deepEqual(plat(fusionner(anonymiser(1), anonymiser("x"))), plat(fusionner(anonymiser("x"), anonymiser(1))));
  const deux = forme(["a@b.test", "texte libre"]).element;
  assert.deepEqual(
    deux.formes.map((x) => x.classe),
    ["email", "texte"],
  );
});

test("un champ facultatif dans un élément d'élément : le drapeau tient à travers les fusions", () => {
  const f = forme([{ a: { b: 1 } }, { a: { c: 2 } }, { a: { b: 3, c: 4 } }]);
  assert.equal(f.element.champs.a.champs.b.facultatif, true);
  assert.equal(f.element.champs.a.champs.c.facultatif, true);
  assert.equal(f.element.champs.a.facultatif, undefined);
});

test("stable : la même entrée donne la même sortie, quel que soit l'ordre des clés et des passes", () => {
  const a = { z: [{ k: 1, j: "x" }, { k: 2 }], a: { m: null, b: "2024-01-01" }, "cus_Nf3kLm9xYz": 1, "autre@mail.example.org": 2 };
  const b = { "autre@mail.example.org": 2, a: { b: "2024-01-01", m: null }, "cus_Nf3kLm9xYz": 1, z: [{ j: "x", k: 1 }, { k: 2 }] };
  assert.equal(sortie(a), sortie(a));
  assert.equal(sortie(a), sortie(structuredClone(a)));
  assert.equal(sortie(a), sortie(b));
});

test("la forme rendue est gelée, reconnue, et une copie ne l'est plus", () => {
  const n = anonymiser({ a: [1] });
  assert.equal(estAnonymise(n), true);
  assert.throws(() => {
    n.t = "autre";
  }, TypeError);
  assert.throws(() => {
    n.champs.a.element.exemple = 1;
  }, TypeError);
  assert.equal(estAnonymise(structuredClone(n)), false);
  assert.equal(estAnonymise(plat(n)), false);
  assert.equal(estAnonymise({ ...n }), false);
});

test("des bornes qui refusent, jamais une troncature", () => {
  const nid = (n) => {
    let v = "feuille";
    for (let i = 0; i < n; i++) v = [v];
    return v;
  };
  assert.doesNotThrow(() => anonymiser(nid(BORNES.profondeur)));
  assert.throws(() => anonymiser(nid(BORNES.profondeur + 1)), (e) => e instanceof ErreurAnonymisation && e.code === "profondeur");
  assert.throws(() => anonymiser(nid(5000)), (e) => e.code === "profondeur");
  assert.throws(() => anonymiser(new Array(BORNES.valeurs + 1).fill(null)), (e) => e.code === "taille");
  assert.throws(() => anonymiser(Object.fromEntries(Array.from({ length: BORNES.cles + 1 }, (_, i) => [`k${i}`, 1]))), (e) => e.code === "cles");
  for (const mauvais of [undefined, () => 1, new Date(), new Map(), 1n, Number.NaN, Number.POSITIVE_INFINITY, Symbol("x"), { a: undefined }, [new Set()], Object.create({ herite: 1 })])
    assert.throws(() => anonymiser(mauvais), (e) => e instanceof ErreurAnonymisation && e.code === "type");
});

test("un gros arbre se réduit vite", () => {
  const N = 30_000;
  const gros = Array.from({ length: N }, (_, i) => ({ id: `zqx${i}`, courriel: `zqx${i}@zqx.test`, n: i, sous: { a: `t${i}` } }));
  const part = gros.slice(0, N / PARTS);
  verifierLineaire("un gros arbre", { morceau: () => sortie(part), entier: () => sortie(gros), limite: 3000 });
  assert.ok(!sortie(gros).includes("zqx"));
});

test("les clés piégées ne touchent ni le prototype ni la sortie", () => {
  const piege = JSON.parse('{"__proto__":{"zqx12345a":1},"constructor":{"prototype":{"zqx67890b":2}},"id":1}');
  const s = sortie(piege, new Set(["__proto__", "constructor", "prototype"]));
  assert.ok(!s.includes("zqx"));
  assert.equal(({}).zqx12345a, undefined);
  assert.equal(forme(piege).t, "dictionnaire");
  assert.equal(clesFabriquees(anonymiser(piege)), 5);
});

test("une union de plus de seize formes est refusée, sans troncature", () => {
  const dixSept = [null, true, 1, 1.5, "", "t", "a@b.ch", "https://x.ch", "00000000-0000-4000-8000-000000000000", "2024-01-01T00:00:00Z", "2024-01-01", "12", "1.5", "+99900000001", "true", "abc123def456ghi", {}, []];
  assert.throws(() => anonymiser({ v: dixSept }, { cles: new Set(["v"]) }), (e) => e instanceof ErreurAnonymisation && e.code === "taille");
  assert.doesNotThrow(() => anonymiser(dixSept.slice(0, 16)));
});

// ---- la propriété : aucun marqueur ne ressort ----------------------------------------------------------------------------

function mulberry32(graine) {
  let a = graine;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Un arbre JSON au hasard, plein de marqueurs uniques, et la liste des marqueurs posés. */
function arbre(graine) {
  const hasard = mulberry32(graine);
  const pick = (l) => l[Math.floor(hasard() * l.length)];
  const marqueurs = [];
  let n = 0;
  const alea = () => Math.floor(hasard() * 36 ** 3).toString(36).padStart(3, "0");
  const marque = () => {
    const m = `zqx${String(++n).padStart(4, "0")}${alea()}`;
    marqueurs.push(m);
    return m;
  };
  const lettres = () => {
    const m = `zqx${"abcdefghij".split("").map(() => pick("abcdefghijklmnop".split(""))).join("")}`;
    marqueurs.push(m);
    return m;
  };
  const champs = ["id", "name", "items", "data", "status", "owner", "meta", "email", "tags", "children", "created_at", "totalAmount"];
  const cleDonnee = () => {
    const m = marque();
    return pick([`${m}@${m}.test`, `${m} ${m}`, String(10_000_000 + n), `cus_${m}`, `${m}é`, `${m}.${m}`, `${m}/x`, lettres(), lettres(), m]);
  };
  const feuille = () => {
    const m = marque();
    const f = hasard();
    if (f < 0.12) return `Bonjour ${m} !`;
    if (f < 0.2) return `${m}@${m}.test`;
    if (f < 0.28) return `https://${m}.test/${m}?q=${m}`;
    if (f < 0.34) return `tok_${m}`;
    if (f < 0.4) return String(7_100_000 + n * 13);
    if (f < 0.46) return 7_100_000 + n * 13;
    if (f < 0.52) return (7_100_000 + n * 13) / 7 + 0.123;
    if (f < 0.56) return `+999${String(1_000_000 + n)}`;
    if (f < 0.6) return `2024-0${1 + (n % 9)}-1${n % 10}T10:00:00Z`;
    if (f < 0.64) return hasard() < 0.5;
    if (f < 0.68) return null;
    if (f < 0.72) return "";
    if (f < 0.76) return `${m}${"é😀".repeat(200)}`;
    return m;
  };
  const noeud = (profondeur) => {
    const f = hasard();
    if (profondeur >= 5 || f < 0.35) return feuille();
    if (f < 0.65) return Array.from({ length: Math.floor(hasard() * 6) }, () => noeud(profondeur + 1));
    const o = {};
    const k = 1 + Math.floor(hasard() * 6);
    for (let i = 0; i < k; i++) o[hasard() < 0.7 ? pick(champs) : cleDonnee()] = noeud(profondeur + 1);
    // Un nom en lettres seules, clé d'un objet et valeur ailleurs dans la réponse : une donnée.
    if (hasard() < 0.15) {
      const nom = lettres();
      o[nom] = noeud(profondeur + 1);
      o.nom = nom;
    }
    return o;
  };
  return { valeur: { data: noeud(0), n: feuille() }, marqueurs };
}

test("propriété : sur 600 réponses simulées, aucun marqueur ne ressort, même en sous-chaîne, et la sortie reste dans le format", () => {
  let marqueursVus = 0;
  for (let graine = 1; graine <= 600; graine++) {
    const { valeur, marqueurs } = arbre(graine);
    marqueursVus += marqueurs.length;
    const n = anonymiser(valeur);
    const s = JSON.stringify(n).toLowerCase();
    for (const m of marqueurs) {
      assert.ok(!s.includes(m.toLowerCase()), `graine ${graine} : un marqueur ressort`);
      // Les chiffres du marqueur comme les lettres : le préfixe commun, avec son rang.
      assert.ok(!s.includes(m.toLowerCase().slice(0, 7)), `graine ${graine} : un début de marqueur ressort`);
    }
    // Aucun des nombres posés ne ressort, en nombre ou en chaîne.
    assert.ok(!/71\d{5}/.test(s), `graine ${graine} : un nombre ressort`);
    assert.ok(!s.includes("é😀"), `graine ${graine} : de l'unicode de la réponse ressort`);
    assert.doesNotThrow(() => verifierForme(plat(n)));
    assert.equal(JSON.stringify(n), JSON.stringify(anonymiser(structuredClone(valeur))), `graine ${graine} : instable`);
  }
  assert.ok(marqueursVus > 5000);
});

test("propriété : les types et la profondeur d'un arbre à clés techniques se conservent", () => {
  /** Une description indépendante : le genre de chaque valeur, rangé par chemin de clés (tableaux fondus). */
  const chemins = (v, p = "", sortie = new Set()) => {
    if (Array.isArray(v)) v.forEach((x) => chemins(x, `${p}[]`, sortie));
    else if (v && typeof v === "object") for (const [k, x] of Object.entries(v)) chemins(x, `${p}.${k}`, sortie);
    else sortie.add(`${p}:${v === null ? "null" : typeof v === "number" ? (Number.isInteger(v) ? "entier" : "decimal") : typeof v === "boolean" ? "booleen" : "chaine"}`);
    return sortie;
  };
  const dePlus = (n, p = "", sortie = new Set()) => {
    switch (n.t) {
      case "objet":
        for (const [k, x] of Object.entries(n.champs)) dePlus(x, `${p}.${k}`, sortie);
        break;
      case "tableau":
        if (n.element) dePlus(n.element, `${p}[]`, sortie);
        break;
      case "union":
        for (const x of n.formes) dePlus(x, p, sortie);
        break;
      case "chaine":
        sortie.add(`${p}:chaine`);
        break;
      default:
        sortie.add(`${p}:${n.t}`);
    }
    return sortie;
  };
  const v = { data: { items: [{ id: "a1", n: 1, x: 1.5, ok: true, nul: null, sub: { s: "texte" } }, { id: "b2", n: 2 }], total: 2, cursor: "abc" } };
  const cles = new Set(["n", "x", "ok", "nul", "sub", "s"]);
  assert.deepEqual([...dePlus(plat(anonymiser(v, { cles })))].sort(), [...chemins(v)].sort());
  assert.doesNotThrow(() => verifierForme(plat(anonymiser(v, { cles })), cles));
  assert.throws(() => verifierForme(plat(anonymiser(v, { cles })), new Set()), ErreurForme);
});

test("l'auto-contrôle du script passe", () => {
  assert.deepEqual(autoControle(), { ok: true, echecs: [] });
});

// ---- la vérification de forme -------------------------------------------------------------------------------------------

test("la vérification de forme refuse tout ce qui sort du format", () => {
  const bon = plat(anonymiser({ a: [{ b: "x@y.test" }], c: 1 }, { cles: CLES_TEST }));
  assert.doesNotThrow(() => verifierForme(bon, CLES_TEST));
  assert.throws(() => verifierForme(bon), ErreurForme);
  const mauvais = {
    "une clé en trop": { ...bon, plus: 1 },
    "un exemple qui n'est pas la valeur fabriquée": { t: "chaine", classe: "texte", exemple: "Jean Dupont" },
    "une classe inconnue": { t: "chaine", classe: "secret", exemple: "x" },
    "un entier réel": { t: "entier", exemple: 7340291 },
    "un décimal réel": { t: "decimal", exemple: 12.34 },
    "un booléen faux": { t: "booleen", exemple: false },
    "un type inconnu": { t: "autre" },
    "une valeur brute": "jean@exemple.ch",
    "un tableau brut": [],
    "une clé hors liste, en lettres seules": { t: "objet", champs: { Alice: { t: "null" } } },
    "une clé fabriquée": { t: "objet", champs: { cle_exemple_1: { t: "null" } } },
    "une clé qui est un e-mail": { t: "objet", champs: { "jean@exemple.ch": { t: "null" } } },
    "une clé qui est un nombre": { t: "objet", champs: { 4815162342: { t: "null" } } },
    "une clé avec un espace": { t: "objet", champs: { "Prénom du client": { t: "null" } } },
    "un dictionnaire qui garde des clés": { t: "dictionnaire", valeur: { t: "null" }, cles: ["a"] },
    "un champ sans facultatif valide": { t: "objet", champs: { a: { t: "null", facultatif: false } } },
    "un facultatif hors d'un champ": { t: "tableau", element: { t: "null", facultatif: true } },
    "une union dans une union": { t: "union", formes: [{ t: "null" }, { t: "union", formes: [{ t: "null" }, { t: "entier", exemple: 42 }] }] },
    "une union d'une forme": { t: "union", formes: [{ t: "null" }] },
    "un tableau sans élément déclaré": { t: "tableau" },
    "un nœud trop profond": (() => {
      let n = { t: "null" };
      for (let i = 0; i < 40; i++) n = { t: "tableau", element: n };
      return n;
    })(),
  };
  for (const [nom, n] of Object.entries(mauvais)) assert.throws(() => verifierForme(n, CLES_TEST), (e) => e instanceof ErreurForme, nom);
  // Le message d'une erreur ne porte jamais la clé ni la valeur en cause.
  try {
    verifierForme(mauvais["une clé qui est un e-mail"], CLES_TEST);
  } catch (e) {
    assert.ok(!e.message.includes("jean@exemple.ch"));
  }
});

test("la vérification de forme accepte un champ facultatif, une union, un dictionnaire, un tableau vide", () => {
  for (const v of [[{ a: 1 }, { b: 2 }], [1, "a"], { abc12345678: { a: 1 }, def87654321: { a: 2 } }, [], {}, [null]]) assert.doesNotThrow(() => verifierForme(forme(v), CLES_TEST));
});
