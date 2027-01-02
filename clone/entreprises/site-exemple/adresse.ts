// L'adresse de l'appelant, pour la compter.

/**
 * L'en-tête que l'hébergeur écrit lui-même : ici celui de Cloudflare, qu'un navigateur ne peut pas poser. `x-forwarded-for` et ses
 * voisins se lisent comme le navigateur les a écrits. Chez un autre hébergeur, ou derrière un autre relais, ce nom change.
 */
const ENTETE = "cf-connecting-ip";

/** Une IPv4 entière ; une IPv6 par son préfixe /64, dont un abonné change le reste à volonté. Sans adresse lisible, null. */
export function adresseDe(entetes: Headers): string | null {
  const brute = entetes.get(ENTETE) ?? "";
  if (/^(0|[1-9]\d{0,2})(\.(0|[1-9]\d{0,2})){3}$/.test(brute)) return brute.split(".").every((n) => Number(n) < 256) ? brute : null;
  if (!brute.includes(":") || !/^[0-9a-f:.]+$/i.test(brute) || !URL.canParse(`http://[${brute}]/`)) return null;
  // L'URL la rend sous une seule écriture : minuscules, sans zéros de tête, le plus long vide en « :: ».
  const [tete, queue] = new URL(`http://[${brute}]/`).hostname.slice(1, -1).split("::").map((x) => x.split(":").filter(Boolean));
  const g = queue ? [...tete, ...Array<string>(8 - tete.length - queue.length).fill("0"), ...queue] : tete;
  // Une IPv4 portée par une IPv6 : sans cela, toutes partageraient le même préfixe.
  if (["0:0:0:0:0:ffff", "64:ff9b:0:0:0:0"].includes(g.slice(0, 6).join(":"))) return g.slice(6).flatMap((x) => [parseInt(x, 16) >> 8, parseInt(x, 16) & 255]).join(".");
  return g.slice(0, 4).join(":");
}
