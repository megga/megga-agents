import { connection } from "next/server";
import { contactSecurite } from "@/lib/courriel";
import { hoteDe, origines } from "@/lib/hotes";
import { SITE_PUBLIC } from "@/lib/liens-legaux";

// security.txt (RFC 9116) d'app.megga.ai et de console.megga.ai (lot 1 de l'audit, B8), comme la porte du clone et le site :
// l'adresse du support et de la sécurité (CONTACT_SECURITE, Q5 de l'audit), jamais une adresse inventée (sans elle, 404) ;
// la politique de signalement des failles, sur le site (mentions légales, § 4) ; l'adresse canonique de l'hôte qui répond.

/** Six mois de validité, relus à chaque demande : le fichier n'expire jamais tant que la console tourne. */
const VALIDITE_MS = 180 * 86_400_000;
const POLITIQUE = `${SITE_PUBLIC}/mentions-legales/#4-signaler-une-faille`;

export async function GET(requete: Request): Promise<Response> {
  await connection(); // à la requête seulement : la date d'expiration et l'hôte sont ceux du moment
  const contact = contactSecurite();
  if (!contact) return new Response(null, { status: 404, headers: { "cache-control": "no-store" } });
  const o = origines();
  const hote = hoteDe(requete.headers);
  const origine = [o.app, o.console].find((x) => x !== null && new URL(x).host === hote) ?? o.app ?? new URL(requete.url).origin;
  const expire = new Date(Date.now() + VALIDITE_MS).toISOString().replace(/\.\d{3}Z$/, "Z");
  const texte = [
    `Contact: mailto:${contact}`,
    `Expires: ${expire}`,
    "Preferred-Languages: fr, en",
    `Policy: ${POLITIQUE}`,
    `Canonical: ${origine}/.well-known/security.txt`,
    "",
  ].join("\n");
  return new Response(texte, { headers: { "content-type": "text/plain; charset=utf-8", "cache-control": "public, max-age=3600" } });
}
