// La réserve (src/reserve.js) avec un R2 simulé et l'état de recopie de l'objet (src/recopie.js) en mémoire.
// La liste blanche suit la capture des opérations de Litestream 0.5.18 (docs/base-cloudflare/captures/).
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { test } from "node:test";
import { ECRITURES_PAR_MINUTE, EtatRecopie, TICKET_MS } from "../src/recopie.js";
import { CORPS_MAX, analyserCle, crc32Base64, identifiantDeCle, servirReserve, xmlTexte } from "../src/reserve.js";
import { R2Simule } from "./outils/r2.js";

const sha = (d) => createHash("sha256").update(d).digest("hex");
const md5 = (d) => createHash("md5").update(d).digest("base64");
const hexa = (n) => n.toString(16).padStart(16, "0");
const cleLtx = (lignee, niveau, min, max = min) => `${lignee}/000${niveau}/${hexa(min)}-${hexa(max)}.ltx`;

async function cellule({ service = "normal" } = {}) {
  const stockage = new Map();
  const etat = new EtatRecopie(
    { get: async (k) => structuredClone(stockage.get(k)), put: async (k, v) => void stockage.set(k, structuredClone(v)) },
    { attendre: async () => {}, alerter: async () => {} },
  );
  await etat.incarnation(undefined);
  await etat.nouveauBail(service);
  const props = await etat.props({ famille: "clients", identifiant: "essai", juridiction: "eu", objet: "a".repeat(64) });
  const r2 = new R2Simule();
  const journal = [];
  const appels = [];
  const objet = {
    reserveEtat: async (a) => (appels.push("etat"), etat.pourReserve(a)),
    reserveBail: async (a) => (appels.push("bail"), etat.bail(a)),
    reserveDebut: async (a) => (appels.push("debut"), etat.debut(a)),
    reserveFin: async (a) => (appels.push("fin"), etat.fin(a)),
  };
  const envoyer = (chemin, { methode = "GET", corps, entetes = {}, cle = props.secret, somme } = {}) => {
    const h = new Headers({
      authorization: `AWS4-HMAC-SHA256 Credential=${cle}/20261128/auto/s3/aws4_request, SignedHeaders=host, Signature=00`,
      "x-amz-date": "20261128T000000Z",
      "x-amz-content-sha256": somme ?? (corps !== undefined ? sha(corps) : sha("")),
      ...entetes,
    });
    if (corps !== undefined && !("content-length" in entetes)) h.set("content-length", String(Buffer.byteLength(corps)));
    return servirReserve(new Request(`http://r2.megga.internal${chemin}`, { method: methode, headers: h, body: corps }), { props, r2, objet, journal: (e) => journal.push(e) });
  };
  return { etat, props, r2, objet, journal, appels, envoyer };
}

const corpsXml = async (r) => (await r.text()).replace(/^<\?xml[^>]*>\n/, "");

test("les clés de Litestream : forme stricte", () => {
  assert.deepEqual(analyserCle(cleLtx(1, 0, 5)), { lignee: 1, niveau: 0, min: 5, max: 5 });
  assert.deepEqual(analyserCle(cleLtx(2, 9, 1, 40)), { lignee: 2, niveau: 9, min: 1, max: 40 });
  assert.equal(analyserCle(cleLtx(1, 0, 5, 6)), null, "un fichier de niveau 0 porte un seul TXID");
  assert.equal(analyserCle(cleLtx(1, 9, 2, 40)), null, "un instantané part de 1");
  assert.equal(analyserCle(cleLtx(1, 1, 9, 8)), null);
  assert.equal(analyserCle(`1/000a/${hexa(1)}-${hexa(1)}.ltx`), null);
  assert.equal(analyserCle(`../0000/${hexa(1)}-${hexa(1)}.ltx`), null);
  assert.equal(analyserCle(`1/0000/x/${hexa(1)}-${hexa(1)}.ltx`), null);
  assert.equal(analyserCle(`01/0000/${hexa(1)}-${hexa(1)}.ltx`), null);
  assert.equal(identifiantDeCle("AWS4-HMAC-SHA256 Credential=abc/20261128/auto/s3/aws4_request, Signature=1"), "abc");
  assert.equal(identifiantDeCle("Bearer abc"), null);
});

test("le XML du SDK : entités numériques décodées (les guillemets des ETag en &#34;)", () => {
  assert.equal(xmlTexte("&#34;abc&#34; &amp; &#x22;d&#x22; &lt;"), '"abc" & "d" <');
});

test("CRC32 de x-amz-checksum-crc32", () => {
  assert.equal(crc32Base64(new TextEncoder().encode("123456789")), Buffer.from([0xcb, 0xf4, 0x39, 0x26]).toString("base64"));
});

test("/_etat : la lignée et le témoin ; le secret une seule fois ; un bail retiré est refusé", async () => {
  const c = await cellule();
  const r = await c.envoyer("/_etat", { cle: "rien" });
  assert.equal(r.status, 200);
  const e = await r.json();
  assert.equal(e.secret, c.props.secret);
  assert.equal(e.lignee, 1);
  assert.equal(e.temoin, 0);
  const deuxieme = await (await c.envoyer("/_etat")).json();
  assert.equal(deuxieme.secret, null, "un autre processus du conteneur ne l'obtient jamais");
  assert.deepEqual(await (await c.envoyer("/_bail")).json(), { valide: true });
  await c.etat.retirerBail();
  assert.equal((await c.envoyer("/_etat")).status, 403);
  assert.deepEqual(await (await c.envoyer("/_bail")).json(), { valide: false });
});

test("sans le secret du bail comme identifiant de clé, tout est refusé", async () => {
  const c = await cellule();
  const r = await c.envoyer("/recopie?list-type=2&prefix=1/0000/", { cle: "autre" });
  assert.equal(r.status, 403);
  assert.match(await r.text(), /InvalidAccessKeyId/);
  assert.equal((await c.envoyer("/recopie?list-type=2&prefix=1/0000/", { cle: c.props.secret })).status, 200);
});

test("la liste blanche : toute opération ou tout en-tête hors capture répond 501", async () => {
  const c = await cellule();
  const k = cleLtx(1, 1, 1, 3);
  const refus = [
    ["/recopie?prefix=1/0000/", {}], // ListObjects v1
    ["/recopie?list-type=2&prefix=1/0000/&max-keys=5", {}],
    ["/recopie?list-type=2&prefix=1/0000/&start-after=x", {}],
    [`/recopie/${k}?acl`, {}],
    [`/recopie/${k}`, {}], // GetObject sans x-id
    [`/recopie/${k}?x-id=PutObject`, {}], // un nom d'opération qui ne va pas avec GET
    [`/recopie/${k}?x-id=PutObject`, { methode: "PUT", corps: "x", entetes: { "x-amz-copy-source": "/autre/cle" } }],
    [`/recopie/${k}?x-id=PutObject`, { methode: "PUT", corps: "x", entetes: { "x-amz-server-side-encryption": "AES256" } }],
    [`/recopie/${k}?x-id=PutObject`, { methode: "PUT", corps: "x", entetes: { "x-amz-checksum-crc32": "AAAAAA==" } }],
    [`/recopie?location`, {}],
    [`/recopie/${k}?restore`, { methode: "POST", corps: "<x/>" }],
    [`/recopie/${k}?tagging`, { methode: "PUT", corps: "<x/>" }],
    [`/recopie/${k}?x-id=GetObject`, { methode: "PATCH", corps: "x" }],
  ];
  for (const [chemin, options] of refus) {
    const r = await c.envoyer(chemin, options);
    assert.ok([400, 501].includes(r.status), `${options.methode ?? "GET"} ${chemin} : ${r.status}`);
  }
  assert.equal(c.r2.objets.size, 0);
});

test("PutObject : écrit sous le dossier du propriétaire, en création seule, rejoué à l'identique ; le témoin avance", async () => {
  const c = await cellule();
  const corps = "ltx-1";
  const r = await c.envoyer(`/recopie/${cleLtx(1, 0, 1)}?x-id=PutObject`, { methode: "PUT", corps, entetes: { "x-amz-meta-litestream-timestamp": "2026-11-28T02:47:49.898Z" } });
  assert.equal(r.status, 200);
  assert.ok(r.headers.get("etag"));
  const o = c.r2.objets.get(`${c.props.dossier}/${cleLtx(1, 0, 1)}`);
  assert.equal(new TextDecoder().decode(o.donnees), corps);
  assert.equal(o.customMetadata["litestream-timestamp"], "2026-11-28T02:47:49.898Z");
  assert.equal((await c.etat.pourReserve({ bail: c.props.bail })).temoin, 1);
  // Rejouée à l'identique (réponse perdue, nouvel essai du SDK) : acceptée sans rien changer.
  assert.equal((await c.envoyer(`/recopie/${cleLtx(1, 0, 1)}?x-id=PutObject`, { methode: "PUT", corps })).status, 200);
  // Un autre contenu sous un TXID déjà accepté : refusé par le témoin.
  const autre = await c.envoyer(`/recopie/${cleLtx(1, 0, 1)}?x-id=PutObject`, { methode: "PUT", corps: "ltx-1 bis" });
  assert.equal(autre.status, 409);
  assert.match(await autre.text(), /MEGGA-TEMOIN/);
  assert.equal(new TextDecoder().decode(c.r2.objets.get(`${c.props.dossier}/${cleLtx(1, 0, 1)}`).donnees), corps);
  // Un compactage qui viserait une clé déjà écrite avec un autre contenu : refusé (le témoin de son niveau), et la
  // création seule tient même si le témoin du niveau était perdu.
  assert.equal((await c.envoyer(`/recopie/${cleLtx(1, 1, 1, 1)}?x-id=PutObject`, { methode: "PUT", corps: "a" })).status, 200);
  const doublon = await c.envoyer(`/recopie/${cleLtx(1, 1, 1, 1)}?x-id=PutObject`, { methode: "PUT", corps: "b" });
  assert.equal(doublon.status, 409);
  assert.equal((await c.envoyer(`/recopie/${cleLtx(1, 1, 1, 1)}?x-id=PutObject`, { methode: "PUT", corps: "a" })).status, 200, "rejouée à l'identique");
  delete (await c.etat.charger()).niveaux[1];
  const sansTemoin = await c.envoyer(`/recopie/${cleLtx(1, 1, 1, 1)}?x-id=PutObject`, { methode: "PUT", corps: "b" });
  assert.equal(sansTemoin.status, 412);
  assert.match(await sansTemoin.text(), /MEGGA-CREATION-SEULE/);
  // Effacer un instantané puis le recréer avec un autre contenu : refusé par le témoin de son niveau (constat 5).
  assert.equal((await c.envoyer(`/recopie/${cleLtx(1, 9, 1, 1)}?x-id=PutObject`, { methode: "PUT", corps: "instantané" })).status, 200);
  await c.r2.delete(`${c.props.dossier}/${cleLtx(1, 9, 1, 1)}`);
  assert.equal((await c.envoyer(`/recopie/${cleLtx(1, 9, 1, 1)}?x-id=PutObject`, { methode: "PUT", corps: "faux" })).status, 409);
  // Un saut du TXID de niveau 0 au-delà de la fenêtre : refusé, le témoin de niveau 0 ne s'empoisonne pas (ceux des niveaux
  // 1 à 9 : l'essai de la relecture, I4, à la fin de ce fichier).
  assert.equal((await c.envoyer(`/recopie/${cleLtx(1, 0, 0x1fffffffffffff)}?x-id=PutObject`, { methode: "PUT", corps: "x" })).status, 409);
  assert.equal((await c.etat.pourReserve({ bail: c.props.bail })).temoin, 1);
});

test("PutObject : somme fausse, longueur absente ou fausse, aws-chunked, corps trop gros : refusés, rien d'écrit", async () => {
  const c = await cellule();
  const k = `/recopie/${cleLtx(1, 0, 1)}?x-id=PutObject`;
  assert.equal((await c.envoyer(k, { methode: "PUT", corps: "abc", somme: sha("abd") })).status, 400);
  assert.equal((await c.envoyer(k, { methode: "PUT", corps: "abc", somme: "UNSIGNED-PAYLOAD" })).status, 400);
  assert.equal((await c.envoyer(k, { methode: "PUT", corps: "abc", somme: "STREAMING-AWS4-HMAC-SHA256-PAYLOAD" })).status, 400);
  assert.equal((await c.envoyer(k, { methode: "PUT", corps: "abc", entetes: { "content-encoding": "aws-chunked" } })).status, 400);
  assert.equal((await c.envoyer(k, { methode: "PUT", corps: "abc", entetes: { "content-length": "2" } })).status, 400);
  assert.equal((await c.envoyer(k, { methode: "PUT", corps: "abc", entetes: { "content-length": "9" } })).status, 400);
  const trop = await c.envoyer(k, { methode: "PUT", corps: "x", entetes: { "content-length": String(CORPS_MAX + 1) } });
  assert.equal(trop.status, 400);
  assert.match(await trop.text(), /EntityTooLarge/);
  assert.equal(c.r2.objets.size, 0);
  assert.equal((await c.etat.pourReserve({ bail: c.props.bail })).temoin, 0);
});

test("un bail retiré : plus aucune écriture, et la lecture reste possible", async () => {
  const c = await cellule();
  assert.equal((await c.envoyer(`/recopie/${cleLtx(1, 0, 1)}?x-id=PutObject`, { methode: "PUT", corps: "a" })).status, 200);
  await c.etat.retirerBail();
  const r = await c.envoyer(`/recopie/${cleLtx(1, 0, 2)}?x-id=PutObject`, { methode: "PUT", corps: "b" });
  assert.equal(r.status, 403);
  assert.match(await r.text(), /MEGGA-BAIL-RETIRE/);
  assert.equal((await c.envoyer(`/recopie/${cleLtx(1, 0, 1)}`, { methode: "HEAD" })).status, 200);
  assert.equal(c.r2.objets.size, 1);
});

test("les lignées : la courante seule en écriture ; la source d'une lignée en préparation en lecture seule", async () => {
  const c = await cellule();
  assert.equal((await c.envoyer(`/recopie/${cleLtx(2, 0, 1)}?x-id=PutObject`, { methode: "PUT", corps: "a" })).status, 403);
  assert.equal((await c.envoyer("/recopie?list-type=2&prefix=2/0000/")).status, 403);
  assert.equal((await c.envoyer("/recopie?list-type=2&prefix=")).status, 403);
  assert.equal((await c.envoyer("/recopie?list-type=2&prefix=1/")).status, 200);
  assert.equal((await c.envoyer("/recopie?list-type=2&prefix=1/generations/&delimiter=/")).status, 200);
  // Une lignée en préparation (lignée neuve après une attente expirée, ou une restauration) : écrit la 2, lit la 1.
  const r = await cellule();
  r.props.lignee = 2;
  r.props.source = 1;
  r.etat.etat.bail.lignee = 2;
  assert.equal((await r.envoyer("/recopie?list-type=2&prefix=1/0000/")).status, 200);
  assert.equal((await r.envoyer(`/recopie/${cleLtx(1, 0, 1)}?x-id=PutObject`, { methode: "PUT", corps: "a" })).status, 403);
});

test("ListObjectsV2 : clés rendues sans le dossier, curseurs scellés au-delà de 1 000", async () => {
  const c = await cellule();
  for (let i = 1; i <= 1205; i++) await c.r2.put(`${c.props.dossier}/${cleLtx(1, 1, i)}`, "x");
  await c.r2.put(`clients/autre/${"b".repeat(32)}/1/0001/${hexa(1)}-${hexa(1)}.ltx`, "autre propriétaire");
  const p1 = await corpsXml(await c.envoyer("/recopie?list-type=2&prefix=1/0001/"));
  assert.equal((p1.match(/<Contents>/g) ?? []).length, 1000);
  assert.match(p1, /<IsTruncated>true<\/IsTruncated>/);
  assert.ok(!p1.includes(c.props.dossier), "le dossier n'est jamais rendu");
  const jeton = /<NextContinuationToken>([^<]+)<\/NextContinuationToken>/.exec(p1)[1];
  const p2 = await corpsXml(await c.envoyer(`/recopie?list-type=2&prefix=1/0001/&continuation-token=${encodeURIComponent(jeton)}`));
  assert.equal((p2.match(/<Contents>/g) ?? []).length, 205);
  assert.match(p2, /<IsTruncated>false<\/IsTruncated>/);
  // Un curseur falsifié, ou pris pour un autre préfixe : refusé.
  const faux = jeton.replace(/^./, (x) => (x === "A" ? "B" : "A"));
  assert.equal((await c.envoyer(`/recopie?list-type=2&prefix=1/0001/&continuation-token=${encodeURIComponent(faux)}`)).status, 400);
  assert.equal((await c.envoyer(`/recopie?list-type=2&prefix=1/0002/&continuation-token=${encodeURIComponent(jeton)}`)).status, 400);
});

test("GetObject avec plage, HeadObject avec l'horodatage de Litestream", async () => {
  const c = await cellule();
  const donnees = "0123456789";
  await c.envoyer(`/recopie/${cleLtx(1, 0, 1)}?x-id=PutObject`, { methode: "PUT", corps: donnees, entetes: { "x-amz-meta-litestream-timestamp": "2026-11-28T02:47:49Z" } });
  const g = await c.envoyer(`/recopie/${cleLtx(1, 0, 1)}?x-id=GetObject`, { entetes: { range: "bytes=4-" } });
  assert.equal(g.status, 206);
  assert.equal(await g.text(), "456789");
  assert.equal(g.headers.get("content-range"), "bytes 4-9/10");
  const b = await c.envoyer(`/recopie/${cleLtx(1, 0, 1)}?x-id=GetObject`, { entetes: { range: "bytes=2-4" } });
  assert.equal(await b.text(), "234");
  assert.equal((await c.envoyer(`/recopie/${cleLtx(1, 0, 1)}?x-id=GetObject`, { entetes: { range: "bytes=0-1,3-4" } })).status, 416);
  const h = await c.envoyer(`/recopie/${cleLtx(1, 0, 1)}`, { methode: "HEAD" });
  assert.equal(h.headers.get("x-amz-meta-litestream-timestamp"), "2026-11-28T02:47:49Z");
  assert.equal(h.headers.get("content-length"), "10");
  assert.equal((await c.envoyer(`/recopie/${cleLtx(1, 0, 2)}`, { methode: "HEAD" })).status, 404);
  assert.match(await (await c.envoyer(`/recopie/${cleLtx(1, 0, 2)}?x-id=GetObject`)).text(), /NoSuchKey/);
});

test("l'envoi en plusieurs parties : sommes vérifiées par partie, ETag en &#34; décodés, témoin à la fin", async () => {
  const c = await cellule();
  const k = cleLtx(1, 0, 1);
  const init = await corpsXml(await c.envoyer(`/recopie/${k}?uploads`, { methode: "POST", corps: "" }));
  const uploadId = /<UploadId>([^<]+)<\/UploadId>/.exec(init)[1];
  const p1 = Buffer.alloc(5 * 1024 * 1024, 1);
  const p2 = Buffer.from("fin");
  const faux = await c.envoyer(`/recopie/${k}?partNumber=1&uploadId=${encodeURIComponent(uploadId)}&x-id=UploadPart`, { methode: "PUT", corps: p1, somme: sha(p2) });
  assert.equal(faux.status, 400, "une partie abîmée en route est refusée");
  const e1 = (await c.envoyer(`/recopie/${k}?partNumber=1&uploadId=${encodeURIComponent(uploadId)}&x-id=UploadPart`, { methode: "PUT", corps: p1 })).headers.get("etag");
  const e2 = (await c.envoyer(`/recopie/${k}?partNumber=2&uploadId=${encodeURIComponent(uploadId)}&x-id=UploadPart`, { methode: "PUT", corps: p2 })).headers.get("etag");
  assert.equal((await c.etat.pourReserve({ bail: c.props.bail })).temoin, 0, "rien n'est visible avant la fin");
  const enc = (e) => e.replace(/"/g, "&#34;");
  const fin = `<CompleteMultipartUpload xmlns="http://s3.amazonaws.com/doc/2006-03-01/"><Part><ETag>${enc(e1)}</ETag><PartNumber>1</PartNumber></Part><Part><ETag>${enc(e2)}</ETag><PartNumber>2</PartNumber></Part></CompleteMultipartUpload>`;
  const r = await c.envoyer(`/recopie/${k}?uploadId=${encodeURIComponent(uploadId)}`, { methode: "POST", corps: fin });
  assert.equal(r.status, 200, await r.clone().text());
  assert.match(await r.text(), /<CompleteMultipartUploadResult/);
  assert.equal(c.r2.objets.get(`${c.props.dossier}/${k}`).size, p1.length + 3);
  assert.equal((await c.etat.pourReserve({ bail: c.props.bail })).temoin, 1);
  // Une seconde fin sur une clé qui existe : création seule, l'envoi est abandonné.
  const init2 = await corpsXml(await c.envoyer(`/recopie/${cleLtx(1, 1, 1)}?uploads`, { methode: "POST", corps: "" }));
  const id2 = /<UploadId>([^<]+)<\/UploadId>/.exec(init2)[1];
  await c.r2.put(`${c.props.dossier}/${cleLtx(1, 1, 1)}`, "déjà là");
  const e3 = (await c.envoyer(`/recopie/${cleLtx(1, 1, 1)}?partNumber=1&uploadId=${encodeURIComponent(id2)}&x-id=UploadPart`, { methode: "PUT", corps: p2 })).headers.get("etag");
  const r2 = await c.envoyer(`/recopie/${cleLtx(1, 1, 1)}?uploadId=${encodeURIComponent(id2)}`, { methode: "POST", corps: `<CompleteMultipartUpload><Part><ETag>${enc(e3)}</ETag><PartNumber>1</PartNumber></Part></CompleteMultipartUpload>` });
  assert.equal(r2.status, 412);
  assert.equal(new TextDecoder().decode(c.r2.objets.get(`${c.props.dossier}/${cleLtx(1, 1, 1)}`).donnees), "déjà là");
  assert.equal(c.r2.envois.has(id2), false, "l'envoi refusé est abandonné");
});

test("DeleteObjects : CRC32 et MD5 vérifiés, la lignée courante seule, jamais le dernier fichier de niveau 0", async () => {
  const c = await cellule();
  for (let i = 1; i <= 3; i++) await c.envoyer(`/recopie/${cleLtx(1, 0, i)}?x-id=PutObject`, { methode: "PUT", corps: `l${i}` });
  const corps = (cles) => `<Delete xmlns="http://s3.amazonaws.com/doc/2006-03-01/">${cles.map((k) => `<Object><Key>${k}</Key></Object>`).join("")}</Delete>`;
  const effacer = (cles, entetes) => {
    const d = corps(cles);
    return c.envoyer("/recopie?delete", { methode: "POST", corps: d, entetes: { "content-md5": md5(d), "x-amz-checksum-crc32": crc32Base64(Buffer.from(d)), "content-type": "application/xml", ...entetes } });
  };
  assert.equal((await effacer([cleLtx(1, 0, 3)])).status, 403, "le dernier fichier de niveau 0 est protégé");
  assert.equal((await effacer([cleLtx(2, 0, 1)])).status, 403);
  assert.equal((await effacer([`1/../x`])).status, 403);
  assert.equal((await effacer([cleLtx(1, 0, 1)], { "x-amz-checksum-crc32": "AAAAAA==" })).status, 400);
  const r = await effacer([cleLtx(1, 0, 1), cleLtx(1, 0, 2)]);
  assert.equal(r.status, 200);
  assert.match(await r.text(), /<Deleted><Key>1\/0000\/0000000000000001-0000000000000001.ltx<\/Key><\/Deleted>/);
  assert.deepEqual([...c.r2.objets.keys()], [`${c.props.dossier}/${cleLtx(1, 0, 3)}`]);
});

test("objet injoignable : une erreur passagère (503), que Litestream réessaie ; rien d'écrit", async () => {
  const c = await cellule();
  c.objet.reserveDebut = async () => {
    throw new Error("objet parti");
  };
  const r = await c.envoyer(`/recopie/${cleLtx(1, 0, 1)}?x-id=PutObject`, { methode: "PUT", corps: "a" });
  assert.equal(r.status, 503);
  assert.match(await r.text(), /ServiceUnavailable/);
  assert.equal(c.r2.objets.size, 0);
});

test("R2 indisponible pendant une écriture : 503, le ticket est rendu, le témoin ne bouge pas", async () => {
  const c = await cellule();
  c.r2.panne = (op) => {
    if (op === "put") throw new Error("internal error");
  };
  const r = await c.envoyer(`/recopie/${cleLtx(1, 0, 1)}?x-id=PutObject`, { methode: "PUT", corps: "a" });
  assert.equal(r.status, 503);
  const e = await c.etat.charger();
  assert.equal(Object.keys(e.tickets).length, 0);
  assert.equal(e.temoins[1], 0);
});

test("les journaux : l'opération, la taille, la durée, le résultat ; jamais un contenu, une clé ou l'en-tête authorization", async () => {
  const c = await cellule();
  await c.envoyer(`/recopie/${cleLtx(1, 0, 1)}?x-id=PutObject`, { methode: "PUT", corps: "secret de conversation" });
  const texte = JSON.stringify(c.journal);
  assert.ok(!texte.includes("secret de conversation"));
  assert.ok(!texte.includes(c.props.secret));
  assert.ok(!texte.includes("Credential"));
  assert.deepEqual(Object.keys(c.journal[0]).sort(), ["evt", "famille", "identifiant", "ms", "niveau", "octets", "op", "statut"]);
});

test("une fin d'envoi rejouée (réponse perdue) est acceptée ; une partie ou un abandon d'un bail retiré est refusé (revue, constats 6 et 9)", async () => {
  const c = await cellule();
  const k = cleLtx(1, 0, 1);
  const init = await corpsXml(await c.envoyer(`/recopie/${k}?uploads`, { methode: "POST", corps: "" }));
  const uploadId = /<UploadId>([^<]+)<\/UploadId>/.exec(init)[1];
  assert.match(uploadId, /~[0-9a-f]{32}$/);
  const e1 = (await c.envoyer(`/recopie/${k}?partNumber=1&uploadId=${encodeURIComponent(uploadId)}&x-id=UploadPart`, { methode: "PUT", corps: "petite" })).headers.get("etag");
  const fin = `<CompleteMultipartUpload><Part><ETag>${e1.replace(/"/g, "&#34;")}</ETag><PartNumber>1</PartNumber></Part></CompleteMultipartUpload>`;
  assert.equal((await c.envoyer(`/recopie/${k}?uploadId=${encodeURIComponent(uploadId)}`, { methode: "POST", corps: fin })).status, 200);
  const rejouee = await c.envoyer(`/recopie/${k}?uploadId=${encodeURIComponent(uploadId)}`, { methode: "POST", corps: fin });
  assert.equal(rejouee.status, 200, "le même envoi : accepté sans rien changer");
  // Un autre envoi vers la même clé : refusé (le témoin), le contenu gardé.
  const init2 = await corpsXml(await c.envoyer(`/recopie/${k}?uploads`, { methode: "POST", corps: "" }));
  const id2 = /<UploadId>([^<]+)<\/UploadId>/.exec(init2)[1];
  const e2 = (await c.envoyer(`/recopie/${k}?partNumber=1&uploadId=${encodeURIComponent(id2)}&x-id=UploadPart`, { methode: "PUT", corps: "autre" })).headers.get("etag");
  const fin2 = `<CompleteMultipartUpload><Part><ETag>${e2}</ETag><PartNumber>1</PartNumber></Part></CompleteMultipartUpload>`;
  assert.equal((await c.envoyer(`/recopie/${k}?uploadId=${encodeURIComponent(id2)}`, { methode: "POST", corps: fin2 })).status, 409);
  assert.equal(new TextDecoder().decode(c.r2.objets.get(`${c.props.dossier}/${k}`).donnees), "petite");
  // Un identifiant d'envoi sans jeton : inconnu.
  assert.equal((await c.envoyer(`/recopie/${k}?partNumber=1&uploadId=abc&x-id=UploadPart`, { methode: "PUT", corps: "x" })).status, 404);
  // Un bail retiré : ni partie, ni abandon.
  const init3 = await corpsXml(await c.envoyer(`/recopie/${cleLtx(1, 0, 2)}?uploads`, { methode: "POST", corps: "" }));
  const id3 = /<UploadId>([^<]+)<\/UploadId>/.exec(init3)[1];
  await c.etat.retirerBail();
  assert.equal((await c.envoyer(`/recopie/${cleLtx(1, 0, 2)}?partNumber=1&uploadId=${encodeURIComponent(id3)}&x-id=UploadPart`, { methode: "PUT", corps: "x" })).status, 403);
  assert.equal((await c.envoyer(`/recopie/${cleLtx(1, 0, 2)}?uploadId=${encodeURIComponent(id3)}`, { methode: "DELETE" })).status, 403);
});

test("le XML d'une suppression se lit en temps linéaire (revue, constat 14)", async () => {
  const c = await cellule();
  const gros = `<Delete>${"<Object>".repeat(1)}${"<".repeat(1024 * 1024 - 100)}</Delete>`;
  const debut = Date.now();
  const r = await c.envoyer("/recopie?delete", { methode: "POST", corps: gros, entetes: { "content-md5": md5(gros), "x-amz-checksum-crc32": crc32Base64(Buffer.from(gros)) } });
  assert.equal(r.status, 400);
  assert.ok(Date.now() - debut < 1000, `${Date.now() - debut} ms`);
});

test("un instantané ou un compactage au TXID bien au-dessus du témoin de niveau 0 : refusé, alerté ; les vrais passent toujours (relecture, I4)", async () => {
  const c = await cellule();
  const alertes = [];
  c.etat.alerter = async (quoi, m) => void alertes.push([quoi, m]);
  const mettre = (cle) => c.envoyer(`/recopie/${cle}?x-id=PutObject`, { methode: "PUT", corps: `ltx ${cle}` });
  for (const txid of [1, 2, 3]) assert.equal((await mettre(cleLtx(1, 0, txid))).status, 200);
  // Avec le secret du bail, un faux instantané au TXID énorme : il empoisonnerait le témoin du niveau 9.
  const faux = await mettre("1/0009/0000000000000001-001fffffffffffff.ltx");
  assert.equal(faux.status, 409);
  assert.match(await faux.text(), /MEGGA-TEMOIN/);
  assert.equal((await mettre(cleLtx(1, 1, 1, 104))).status, 409, "un compactage de même");
  assert.equal(c.r2.objets.size, 3, "rien d'écrit");
  assert.deepEqual(alertes.map((a) => a[0]), ["recopie_temoin"], "une alerte, une fois par heure");
  assert.match(alertes[0][1], /niveau 9 : TXID 9007199254740991 bien au-dessus du témoin 3/);
  // Le compactage et l'instantané de Litestream, eux, passent : jusqu'au témoin, ou à peine en avance sur lui.
  assert.equal((await mettre(cleLtx(1, 1, 1, 3))).status, 200);
  assert.equal((await mettre(cleLtx(1, 9, 1, 3))).status, 200);
  assert.equal((await mettre(cleLtx(1, 9, 1, 103))).status, 200);
});

test("PutObject en flux, comme dans un Worker : la somme vérifiée par R2 (un FixedLengthStream de remplacement)", async () => {
  // Node n'a pas FixedLengthStream : dans les autres essais, la réserve lit le corps en entier et vérifie sa somme. Avec
  // ce remplaçant, la branche de la production tourne : le corps part en flux, et R2 vérifie la somme annoncée.
  globalThis.FixedLengthStream = class extends TransformStream {
    constructor(longueur) {
      let vus = 0;
      super({
        transform: (morceau, controleur) => {
          vus += morceau.byteLength;
          controleur.enqueue(morceau);
        },
        flush: (controleur) => {
          if (vus !== longueur) controleur.error(new TypeError("longueur fausse"));
        },
      });
    }
  };
  try {
    const c = await cellule();
    const k = cleLtx(1, 0, 1);
    const faux = await c.envoyer(`/recopie/${k}?x-id=PutObject`, { methode: "PUT", corps: "abc", somme: sha("abd") });
    assert.equal(faux.status, 400);
    assert.match(await faux.text(), /BadDigest.*somme refusée par R2/);
    assert.equal(c.r2.objets.size, 0);
    assert.equal((await c.etat.pourReserve({ bail: c.props.bail })).temoin, 0);
    assert.equal((await c.envoyer(`/recopie/${k}?x-id=PutObject`, { methode: "PUT", corps: "abc" })).status, 200);
    assert.equal(new TextDecoder().decode(c.r2.objets.get(`${c.props.dossier}/${k}`).donnees), "abc");
    assert.equal((await c.etat.pourReserve({ bail: c.props.bail })).temoin, 1);
  } finally {
    delete globalThis.FixedLengthStream;
  }
});

// Un envoi en plusieurs parties d'une seule partie, prêt à finir, et les écritures d'une clé (relecture, les mineurs).
function ecritures(c, k) {
  const chemin = `/recopie/${k}`;
  return {
    ouvrir: async (corps) => {
      const init = await corpsXml(await c.envoyer(`${chemin}?uploads`, { methode: "POST", corps: "" }));
      const id = /<UploadId>([^<]+)<\/UploadId>/.exec(init)[1];
      const etag = (await c.envoyer(`${chemin}?partNumber=1&uploadId=${encodeURIComponent(id)}&x-id=UploadPart`, { methode: "PUT", corps })).headers.get("etag");
      return { id, r2: id.slice(0, id.lastIndexOf("~")), fin: `<CompleteMultipartUpload><Part><ETag>${etag}</ETag><PartNumber>1</PartNumber></Part></CompleteMultipartUpload>` };
    },
    finir: (envoi) => c.envoyer(`${chemin}?uploadId=${encodeURIComponent(envoi.id)}`, { methode: "POST", corps: envoi.fin }),
    mettre: (corps) => c.envoyer(`${chemin}?x-id=PutObject`, { methode: "PUT", corps }),
    contenu: () => new TextDecoder().decode(c.r2.objets.get(`${c.props.dossier}/${k}`).donnees),
  };
}

/** Au premier appel de `r2[operation]`, `glisser()` se joue en entier : après la réponse d'un « head », avant un « put ». */
function glisserPendant(r2, operation, glisser) {
  const vraie = r2[operation].bind(r2);
  const glissee = { reponse: null };
  let faite = false;
  r2[operation] = async (...a) => {
    const premiere = !faite;
    faite = true;
    // « head » répond d'abord (la clé est absente) : l'autre écriture arrive avant le « complete ».
    const o = operation === "head" ? await vraie(...a) : null;
    if (premiere) glissee.reponse = await glisser();
    return operation === "head" ? o : vraie(...a);
  };
  return glissee;
}

test("la fin d'un envoi en plusieurs parties et une autre écriture de la même clé ne se croisent pas : la seconde est refusée, rien n'est écrasé (relecture)", async () => {
  const c = await cellule();
  // B finit son envoi ; A, un envoi simple de la même clé, arrive entre le « head » et le « complete » de B.
  const un = ecritures(c, cleLtx(1, 0, 1));
  const b = await un.ouvrir("contenu de B");
  const a = glisserPendant(c.r2, "head", () => un.mettre("contenu de A"));
  assert.equal((await un.finir(b)).status, 200);
  assert.equal(a.reponse.status, 503, "A n'est pas acquitté : une réponse à réessayer");
  assert.match(await a.reponse.text(), /MEGGA-CONCURRENT/);
  assert.equal(un.contenu(), "contenu de B");
  // A réessaie, B fini : le témoin le refuse, le contenu de B reste.
  const encore = await un.mettre("contenu de A");
  assert.equal(encore.status, 409);
  assert.match(await encore.text(), /MEGGA-TEMOIN/);
  assert.equal(un.contenu(), "contenu de B");
  assert.equal((await c.etat.pourReserve({ bail: c.props.bail })).temoin, 1);
  // De même pour la fin d'un autre envoi vers la même clé : refusée ; réessayée, elle est abandonnée.
  const deux = ecritures(c, cleLtx(1, 0, 2));
  const premier = await deux.ouvrir("premier envoi");
  const second = await deux.ouvrir("second envoi");
  const glissee = glisserPendant(c.r2, "head", () => deux.finir(second));
  assert.equal((await deux.finir(premier)).status, 200);
  assert.equal(glissee.reponse.status, 503);
  assert.equal(deux.contenu(), "premier envoi");
  assert.equal(c.r2.envois.has(second.r2), true, "l'envoi refusé reste ouvert : il peut réessayer");
  assert.equal((await deux.finir(second)).status, 409);
  assert.equal(c.r2.envois.has(second.r2), false, "refusé pour de bon, il est abandonné");
  assert.equal(deux.contenu(), "premier envoi");
  // Et dans l'autre sens : la fin d'un envoi arrive pendant un envoi simple de la même clé. Elle est refusée, l'envoi simple gardé.
  const trois = ecritures(c, cleLtx(1, 0, 3));
  const tard = await trois.ouvrir("envoi en plusieurs parties");
  const pendant = glisserPendant(c.r2, "put", () => trois.finir(tard));
  assert.equal((await trois.mettre("envoi simple")).status, 200);
  assert.equal(pendant.reponse.status, 503);
  assert.equal(trois.contenu(), "envoi simple");
  assert.equal((await trois.finir(tard)).status, 409);
  assert.equal(Object.keys((await c.etat.charger()).tickets).length, 0);
  // Deux envois simples qui se croisent n'attendent pas : la création seule de R2 n'en garde qu'un, l'autre échoue.
  const quatre = ecritures(c, cleLtx(1, 0, 4));
  const croise = glisserPendant(c.r2, "put", () => quatre.mettre("le second, arrivé le premier dans R2"));
  const lent = await quatre.mettre("le premier, encore en route");
  assert.equal(croise.reponse.status, 200);
  assert.equal(lent.status, 412);
  assert.match(await lent.text(), /MEGGA-CREATION-SEULE/);
  assert.equal(quatre.contenu(), "le second, arrivé le premier dans R2");
});

test("la même fin d'envoi, rejouée après une fin perdue, passe encore ; son ticket resté ne retient une autre écriture que deux minutes", async () => {
  const c = await cellule();
  const h = { t: Date.now() };
  c.etat.maintenant = () => h.t;
  const un = ecritures(c, cleLtx(1, 0, 1));
  const b = await un.ouvrir("contenu de B");
  // La fin de B arrive dans R2, mais l'objet ne l'apprend pas (la réserve disparaît avant de lui rendre compte).
  const fin = c.objet.reserveFin;
  c.objet.reserveFin = async (x) => {
    if (x.operation !== "complete") return fin(x);
    throw new Error("objet parti");
  };
  assert.equal((await un.finir(b)).status, 200);
  c.objet.reserveFin = fin;
  assert.equal(Object.values((await c.etat.charger()).tickets).filter((t) => t.operation === "complete").length, 1, "le ticket est resté");
  // Litestream rejoue la même fin (il n'a pas eu la réponse) : reconnue par son jeton, acceptée sans rien changer.
  assert.equal((await un.finir(b)).status, 200);
  assert.equal(un.contenu(), "contenu de B");
  // Une autre écriture de cette clé attend tant que le ticket peut encore être une écriture en cours.
  assert.equal((await un.mettre("autre contenu")).status, 503);
  h.t += TICKET_MS + 1;
  // Au-delà, le ticket ne compte plus : l'écriture va jusqu'à R2, dont la création seule la refuse.
  const apres = await un.mettre("autre contenu");
  assert.equal(apres.status, 412);
  assert.match(await apres.text(), /MEGGA-CREATION-SEULE/);
  assert.equal(un.contenu(), "contenu de B");
});

test("l'ouverture d'un envoi en plusieurs parties est déclarée à l'objet : comptée dans le débit, refusée au plafond et sous un bail retiré (relecture)", async () => {
  const c = await cellule();
  const maintenant = Date.now();
  c.etat.maintenant = () => maintenant; // la même minute pour tout l'essai
  const ouvrir = (txid) => c.envoyer(`/recopie/${cleLtx(1, 1, 1, txid)}?uploads`, { methode: "POST", corps: "" });
  for (const txid of [1, 2, 3]) assert.equal((await ouvrir(txid)).status, 200);
  const e = await c.etat.charger();
  assert.equal(e.compteur.n, 3, "chaque ouverture compte dans le débit du propriétaire");
  assert.equal(Object.keys(e.tickets).length, 0, "et son ticket est rendu");
  // Au plafond de la minute : 503, que Litestream réessaie ; rien n'est ouvert dans R2.
  e.compteur.n = ECRITURES_PAR_MINUTE;
  const plafond = await ouvrir(4);
  assert.equal(plafond.status, 503);
  assert.match(await plafond.text(), /SlowDown/);
  assert.equal(c.r2.envois.size, 3);
  // Sous un bail retiré : refusée, rien n'est ouvert.
  e.compteur.n = 0;
  await c.etat.retirerBail();
  const retire = await ouvrir(5);
  assert.equal(retire.status, 403);
  assert.match(await retire.text(), /MEGGA-BAIL-RETIRE/);
  assert.equal(c.r2.envois.size, 3);
});

test("ListObjectsV2 : une clé hors du dossier, si la liaison en rendait une, est écartée et signalée", async () => {
  const c = await cellule();
  await c.r2.put(`${c.props.dossier}/${cleLtx(1, 1, 1)}`, "x");
  // La clé d'un autre propriétaire, que la liaison ne devrait jamais rendre sous ce préfixe.
  const intruse = `clients/autre/${"b".repeat(32)}/${cleLtx(1, 1, 2)}`;
  const lister = c.r2.list.bind(c.r2);
  c.r2.list = async (options) => {
    const l = await lister(options);
    return { ...l, objects: [...l.objects, { key: intruse, uploaded: new Date(), httpEtag: '"0"', size: 1 }] };
  };
  const liste = await corpsXml(await c.envoyer("/recopie?list-type=2&prefix=1/0001/"));
  assert.equal((liste.match(/<Contents>/g) ?? []).length, 1);
  assert.match(liste, /<KeyCount>1<\/KeyCount>/);
  assert.ok(liste.includes(`<Key>${cleLtx(1, 1, 1)}</Key>`));
  // Sans le filtre, elle sortirait coupée à la longueur du dossier : le fichier d'un autre, rendu comme le sien.
  assert.ok(!liste.includes(cleLtx(1, 1, 2)) && !liste.includes("autre"));
  assert.deepEqual(c.journal.filter((j) => j.evt === "reserve_anomalie"), [{ evt: "reserve_anomalie", quoi: "cle_hors_dossier" }]);
});
