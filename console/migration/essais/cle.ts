// Un authentificateur WebAuthn logiciel pour les essais (phase 6, lot 6) : une vraie clé P-256, une attestation « none » et
// des assertions signées, que vérifient les vraies fonctions de Better Auth (@better-auth/passkey, @simplewebauthn/server).
// Rien n'est simulé côté Better Auth : seul le navigateur et son authentificateur le sont.

import { createHash, generateKeyPairSync, randomBytes, sign } from "node:crypto";

type Cbor = number | string | Uint8Array | Map<Cbor, Cbor>;

function entete(majeur: number, n: number): Buffer {
  if (n < 24) return Buffer.from([(majeur << 5) | n]);
  if (n < 256) return Buffer.from([(majeur << 5) | 24, n]);
  const b = Buffer.alloc(3);
  b[0] = (majeur << 5) | 25;
  b.writeUInt16BE(n, 1);
  return b;
}

/** Le CBOR dont WebAuthn a besoin : entiers, textes, octets, tables. */
function cbor(v: Cbor): Buffer {
  if (typeof v === "number") return v >= 0 ? entete(0, v) : entete(1, -1 - v);
  if (typeof v === "string") {
    const b = Buffer.from(v, "utf8");
    return Buffer.concat([entete(3, b.length), b]);
  }
  if (v instanceof Uint8Array) return Buffer.concat([entete(2, v.length), Buffer.from(v)]);
  return Buffer.concat([entete(5, v.size), ...[...v].flatMap(([k, x]) => [cbor(k), cbor(x)])]);
}

const b64 = (b: Uint8Array) => Buffer.from(b).toString("base64url");
const u32 = (n: number) => {
  const b = Buffer.alloc(4);
  b.writeUInt32BE(n);
  return b;
};

export type Cle = {
  /** La réponse du navigateur à generate-register-options. */
  inscription(challenge: string): Record<string, unknown>;
  /** La réponse du navigateur à generate-authenticate-options ; le compteur de l'authentificateur avance d'un. */
  assertion(challenge: string): Record<string, unknown>;
};

export function nouvelleCle(rpId: string, origine: string): Cle {
  const { privateKey, publicKey } = generateKeyPairSync("ec", { namedCurve: "P-256" });
  const jwk = publicKey.export({ format: "jwk" });
  const id = randomBytes(16);
  const rpIdHash = createHash("sha256").update(rpId).digest();
  let compteur = 0;
  const clientData = (type: string, challenge: string) => Buffer.from(JSON.stringify({ type, challenge, origin: origine, crossOrigin: false }));
  return {
    inscription(challenge) {
      const cose = cbor(new Map<Cbor, Cbor>([[1, 2], [3, -7], [-1, 1], [-2, Buffer.from(jwk.x!, "base64url")], [-3, Buffer.from(jwk.y!, "base64url")]]));
      const longueur = Buffer.alloc(2);
      longueur.writeUInt16BE(id.length);
      // Les drapeaux : présence (0x01), vérification de la personne (0x04), données de la clé jointes (0x40).
      const authData = Buffer.concat([rpIdHash, Buffer.from([0x45]), u32(compteur), Buffer.alloc(16), longueur, id, cose]);
      const attestation = cbor(new Map<Cbor, Cbor>([["fmt", "none"], ["attStmt", new Map()], ["authData", authData]]));
      return {
        id: b64(id), rawId: b64(id), type: "public-key", clientExtensionResults: {}, authenticatorAttachment: "platform",
        response: { clientDataJSON: b64(clientData("webauthn.create", challenge)), attestationObject: b64(attestation), transports: ["internal"] },
      };
    },
    assertion(challenge) {
      compteur++;
      const authData = Buffer.concat([rpIdHash, Buffer.from([0x05]), u32(compteur)]);
      const donnees = clientData("webauthn.get", challenge);
      const signature = sign("sha256", Buffer.concat([authData, createHash("sha256").update(donnees).digest()]), privateKey);
      return {
        id: b64(id), rawId: b64(id), type: "public-key", clientExtensionResults: {}, authenticatorAttachment: "platform",
        response: { clientDataJSON: b64(donnees), authenticatorData: b64(authData), signature: b64(signature) },
      };
    },
  };
}
