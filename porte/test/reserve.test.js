// La réserve (src/reserve.js) avec un R2 simulé et l'état de recopie de l'objet (src/recopie.js) en mémoire.
// La liste blanche suit la capture des opérations de Litestream 0.5.18 (docs/base-cloudflare/captures/).
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { test } from "node:test";
import { EtatRecopie } from "../src/recopie.js";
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

test("PutObject : écrit sous le dossier du propriétaire, en création seule, la somme vérifiée par R2 ; le témoin avance", async () => {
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
  // Un saut du TXID de niveau 0 au-delà de la fenêtre : refusé, le témoin ne s'empoisonne pas.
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
