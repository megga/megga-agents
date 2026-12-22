// L'expéditeur d'un mail, tel que le relais le rend et que l'instance le garde : « Julie Martin <julie@x.fr> », en 300 signes.
// Le nom est écrit par l'expéditeur, comme il veut ; seule l'adresse dit de qui vient le mail.

/** Un champ de cette longueur a été coupé : sa fin, donc son adresse, a pu disparaître. */
export const EXPEDITEUR_MAX = 300;

/** Une adresse, sans aucun signe qui sépare ou entoure les adresses d'un en-tête (RFC 5322), ni signe invisible. */
const ADRESSE = String.raw`[^\s\p{C}<>()[\]\\,;:@"]+@[^\s\p{C}<>()[\]\\,;:@"]+`;
/** Une adresse nue, ou entre chevrons après un nom ; un nom sans guillemets qui a la forme d'une liste d'adresses est refusé. */
const CHAMP = new RegExp(String.raw`^(?:(?:[^<>"@]*|[^<>",;:]*)<(${ADRESSE})>|(${ADRESSE}))$`, "u");
/** Ce qui s'écrit entre guillemets, ou entre parenthèses : jamais une adresse. Un guillemet jamais fermé court jusqu'au bout. */
const ECRIT = /"(?:[^"\\]|\\[^]?)*("|$)|\([^()<>"@]*\)/g;

function lire(champ: string): string | null {
  // Un guillemet jamais fermé reste, et le champ ne se lit pas.
  const m = champ.replace(ECRIT, (t, fin?: string) => (t.startsWith('"') && !fin ? '"' : " ")).trim().match(CHAMP);
  return m ? (m[1] ?? m[2]) : null;
}

/**
 * L'adresse d'un champ d'expéditeur, en minuscules ; null si le champ n'en a pas, a été coupé, ou se lit de deux façons. Pour
 * montrer de qui vient un mail : le destinataire d'un envoi passe par moteur.adresseSeule, plus stricte.
 */
export const adresseExpediteur = (champ: string): string | null => (champ.length === EXPEDITEUR_MAX ? null : (lire(champ)?.toLowerCase() ?? null));

/**
 * Un champ d'expéditeur ramené sous EXPEDITEUR_MAX : le nom se coupe, l'adresse reste entière. Sans adresse lisible, il est
 * coupé à EXPEDITEUR_MAX tout juste : adresseExpediteur n'y lit alors rien.
 */
export function couperExpediteur(champ: string): string {
  if (champ.length < EXPEDITEUR_MAX) return champ;
  const adresse = lire(champ);
  if (!adresse) return champ.slice(0, EXPEDITEUR_MAX);
  const nom = champ.slice(0, champ.lastIndexOf(adresse)).replace(/[\s\p{C}<>()\\,;:@"]+/gu, " ").trim();
  return `${nom.slice(0, Math.max(0, EXPEDITEUR_MAX - 4 - adresse.length))} <${adresse}>`.trim().slice(0, EXPEDITEUR_MAX);
}
