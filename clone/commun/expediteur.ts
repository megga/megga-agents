// L'expéditeur d'un mail, tel que le relais le rend et que l'instance le garde : « Julie Martin <julie@x.fr> », en 300 signes.
// Le nom est écrit par l'expéditeur, comme il veut ; seule l'adresse dit de qui vient le mail.

/** Un champ de cette longueur a été coupé : sa fin, donc son adresse, a pu disparaître. */
export const EXPEDITEUR_MAX = 300;

/** Une adresse, sans aucun signe qui sépare ou entoure les adresses d'un en-tête (RFC 5322). */
const ADRESSE = String.raw`[^\s\p{C}<>()[\]\\,;:@"]+@[\p{L}\p{M}\p{N}._-]+`;
/** Les blancs d'un en-tête, et eux seuls : un autre blanc collé à une adresse nue la rend illisible. */
const BLANCS = String.raw`[ \t\r\n]*`;
/** Un seul « @ » : une adresse nue, ou entre chevrons après un nom. */
const SEULE = new RegExp(String.raw`^(?:[^<>"@]*<(${ADRESSE})>|${BLANCS}(${ADRESSE}))${BLANCS}$`, "u");
/** « Julie @ Atelier » : sans point après le « @ », ce n'est l'adresse de personne. */
const NOM_CHEZ = String.raw`[^<>"@(),;:\\]* @ [\p{L}\p{M}\p{N} '’&-]*`;
/**
 * Plusieurs « @ » : l'adresse ferme le champ, entre chevrons ; avant elle, la même adresse, un nom où un « @ » ne s'écrit
 * qu'entre guillemets ou entre parenthèses, ou NOM_CHEZ. Tout autre champ peut se lire de deux façons.
 */
const DERNIERE = new RegExp(String.raw`^(?:${BLANCS}(${ADRESSE})${BLANCS}|${NOM_CHEZ}|(?:[^<>"@()\\]|"(?:[^"\\]|\\[^])*"|\([^()<>"\\]*\))*)<(${ADRESSE})>${BLANCS}$`, "u");
/** Ce qui s'écrit entre guillemets, ou entre parenthèses : jamais une adresse. Un guillemet jamais fermé court jusqu'au bout, barre finale comprise. */
const ECRIT = /"(?:[^"\\]|\\[^]?)*("|$)|\([^()<>"@]*\)/g;

function lire(champ: string): string | null {
  let a: string | undefined;
  if (champ.indexOf("@") === champ.lastIndexOf("@")) {
    // Un guillemet jamais fermé reste, et le champ ne se lit pas.
    const m = champ.replace(ECRIT, (x, fin?: string) => (x.startsWith('"') && !fin ? '"' : " ")).match(SEULE);
    a = m?.[1] ?? m?.[2];
  } else {
    const m = champ.match(DERNIERE);
    if (m && (!m[1] || m[1].toLowerCase() === m[2].toLowerCase())) a = m[2];
  }
  // Trop longue pour rester entière sous EXPEDITEUR_MAX ; ou avec un signe qui ne se voit pas, ou la variante d'un autre (NFKC).
  if (!a || a.length > EXPEDITEUR_MAX - 3 || a.normalize("NFKC") !== a || /[\p{DI}\u2800]/u.test(a)) return null;
  return a;
}

/**
 * L'adresse d'un champ d'expéditeur, en minuscules ; null si le champ n'en a pas, a été coupé, ou se lit de deux façons. Pour
 * montrer de qui vient un mail : le destinataire d'un envoi passe par moteur.adresseSeule, plus stricte.
 */
export const adresseExpediteur = (champ: string): string | null => (champ.length === EXPEDITEUR_MAX ? null : (lire(champ)?.toLowerCase() ?? null));

/**
 * Un champ d'expéditeur ramené sous EXPEDITEUR_MAX : le nom se coupe, l'adresse reste entière. Sans adresse lisible, il est
 * coupé à EXPEDITEUR_MAX tout juste : adresseExpediteur n'y lit alors rien, et aucune adresse n'y reste pour un autre lecteur.
 */
export function couperExpediteur(champ: string): string {
  if (champ.length < EXPEDITEUR_MAX) return champ;
  const adresse = lire(champ);
  if (!adresse) return champ.slice(0, EXPEDITEUR_MAX).replace(/[<>@]/g, " ");
  const nom = champ.slice(0, Math.max(0, champ.lastIndexOf(`<${adresse}>`))).replace(/[\s\p{C}<>()\\,;:@"]+/gu, " ").trim();
  return `${nom.slice(0, Math.max(0, EXPEDITEUR_MAX - 4 - adresse.length))} <${adresse}>`.trim().slice(0, EXPEDITEUR_MAX);
}
