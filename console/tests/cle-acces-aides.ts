import { createHash, generateKeyPairSync, type KeyObject, randomBytes, sign } from "node:crypto";

// Une clé d'accès d'essai (WebAuthn, ES256, attestation « none ») : ce que rend le navigateur à la pose, puis à l'entrée.

const b64 = (o: Uint8Array) => Buffer.from(o).toString("base64url");
const sha256 = (o: Uint8Array | string) => createHash("sha256").update(o).digest();
/** Présence et vérification de la personne. */
const VERIFIEE = 0x05;
const AVEC_CLE = 0x40;

export type CleEssai = { id: Buffer; privee: KeyObject; publique: Buffer; compteur: number };

export function cleEssai(): CleEssai {
  const { publicKey, privateKey } = generateKeyPairSync("ec", { namedCurve: "P-256" });
  const { x, y } = publicKey.export({ format: "jwk" });
  // La clé publique au format COSE : { 1: 2, 3: -7, -1: 1, -2: x, -3: y }.
  const publique = Buffer.concat([Buffer.from("a5010203262001215820", "hex"), Buffer.from(x!, "base64url"), Buffer.from("225820", "hex"), Buffer.from(y!, "base64url")]);
  return { id: randomBytes(16), privee: privateKey, publique, compteur: 0 };
}

const client = (type: string, defi: string, origine: string) => Buffer.from(JSON.stringify({ type, challenge: defi, origin: origine, crossOrigin: false }));
function donnees(cle: CleEssai, rp: string, drapeaux: number): Buffer {
  const compteur = Buffer.alloc(4);
  compteur.writeUInt32BE(++cle.compteur);
  return Buffer.concat([sha256(rp), Buffer.from([drapeaux]), compteur]);
}

/** La réponse à une pose (/passkey/generate-register-options). */
export function poseDe(cle: CleEssai, o: { challenge: string; rp: { id?: string } }, origine: string) {
  const longueur = Buffer.alloc(2);
  longueur.writeUInt16BE(cle.id.length);
  const auth = Buffer.concat([donnees(cle, o.rp.id!, VERIFIEE | AVEC_CLE), Buffer.alloc(16), longueur, cle.id, cle.publique]);
  // CBOR : { fmt: "none", attStmt: {}, authData }.
  const objet = Buffer.concat([Buffer.from("a363666d74646e6f6e656761747453746d74a068617574684461746158", "hex"), Buffer.from([auth.length]), auth]);
  return {
    id: b64(cle.id),
    rawId: b64(cle.id),
    type: "public-key",
    clientExtensionResults: {},
    response: { clientDataJSON: b64(client("webauthn.create", o.challenge, origine)), attestationObject: b64(objet), transports: ["internal"] },
  };
}

/** La réponse à une entrée (/passkey/generate-authenticate-options). */
export function entreeDe(cle: CleEssai, o: { challenge: string; rpId?: string }, origine: string) {
  const auth = donnees(cle, o.rpId!, VERIFIEE);
  const c = client("webauthn.get", o.challenge, origine);
  return {
    id: b64(cle.id),
    rawId: b64(cle.id),
    type: "public-key",
    clientExtensionResults: {},
    response: { clientDataJSON: b64(c), authenticatorData: b64(auth), signature: b64(sign("sha256", Buffer.concat([auth, sha256(c)]), cle.privee)) },
  };
}
