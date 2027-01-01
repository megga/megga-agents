import "server-only";
import { createHmac } from "node:crypto";

// Le support en ligne (« Contacter le support », dans l'Aide d'un clone et dans celle de l'espace d'une entreprise) : le
// panneau d'Intercom s'ouvre au nom du compte, sur un jeton que la console signe et qu'Intercom vérifie avec la même clé. Il ne dit que ce que l'équipe lit déjà d'une demande :
// l'identifiant de support (lib/clone-support.ts), l'adresse et le prénom ; jamais l'identifiant du compte ni celui du clone.
//  - INTERCOM_ESPACE : l'espace de MEGGA chez Intercom, public (il est dans l'adresse du script) ;
//  - INTERCOM_CLE_IDENTITE : la clé qui signe, un secret (hebergement/secrets.sh). Elle ne sort jamais d'ici.
// L'une des deux absente ou mal formée : le support en ligne n'est pas branché, « Contacter le support » ouvre l'e-mail.

type Env = Record<string, string | undefined>;

/** La durée d'un jeton ; la page le renouvelle avant (components/clone/support-en-ligne.ts). */
const JETON_S = 3600;

function reglages(env: Env): { espace: string; cle: string } | null {
  const espace = env.INTERCOM_ESPACE?.trim() ?? "";
  const cle = env.INTERCOM_CLE_IDENTITE?.trim() ?? "";
  return /^[a-z0-9]{6,12}$/.test(espace) && /^[\x21-\x7e]{32,}$/.test(cle) ? { espace, cle } : null;
}

export const supportBranche = (env: Env = process.env): boolean => reglages(env) !== null;

/** Ce qu'il faut à la page pour ouvrir le support au nom de ce compte (un JWT en HS256) ; null s'il n'est pas branché. */
export function accesSupport(qui: { identifiant: string; courriel: string; prenom: string }, env: Env = process.env, maintenant = Date.now()): { espace: string; jeton: string } | null {
  const r = reglages(env);
  if (!r) return null;
  const iat = Math.floor(maintenant / 1000);
  const morceau = (o: object) => Buffer.from(JSON.stringify(o)).toString("base64url");
  const corps = `${morceau({ alg: "HS256", typ: "JWT" })}.${morceau({ user_id: qui.identifiant, email: qui.courriel, name: qui.prenom, iat, exp: iat + JETON_S })}`;
  return { espace: r.espace, jeton: `${corps}.${createHmac("sha256", r.cle).update(corps).digest("base64url")}` };
}
