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

/** Les longueurs où un champ de destinataires a été coupé : à la garde d'un mail retrouvé (entetes.ts, mains.ts), et au relais. */
const DESTINATAIRES_COUPES = [300, 1000];

/**
 * Où se ferme la parenthèse ouverte en `i`. Si rien ne la ferme, `i` : « Paul :( » est un nom ; ou la fin d'un champ coupé, qui a
 * pu perdre sa fermeture : ses virgules ne séparent alors rien.
 */
function fermeture(signes: string[], i: number, coupe: boolean): number {
  let ouvertes = 0;
  for (let j = i; j < signes.length; j++) {
    if (signes[j] === "(") ouvertes++;
    else if (signes[j] === ")" && --ouvertes === 0) return j;
  }
  return coupe ? signes.length - 1 : i;
}

/**
 * Les destinataires d'un champ, chacun comme il est écrit : séparés par des virgules, hors guillemets et parenthèses. D'un champ
 * coupé, le dernier est ôté.
 */
export function champsDestinataires(champ: string): string[] {
  const coupe = DESTINATAIRES_COUPES.includes(champ.length);
  const signes = champ.match(/"(?:[^"\\]|\\[^]?)*(?:"|$)|\\[^]|[^]/g) ?? [];
  const champs = [""];
  for (let i = 0; i < signes.length; i++) {
    if (signes[i] === ",") {
      champs.push("");
      continue;
    }
    const fin = signes[i] === "(" ? fermeture(signes, i, coupe) : i;
    champs[champs.length - 1] += signes.slice(i, fin + 1).join("");
    i = fin;
  }
  if (coupe) champs.pop();
  return champs;
}

/** Les adresses d'un champ de destinataires, en minuscules : chacun se lit comme un expéditeur, ou ne donne rien. */
export const adressesDestinataires = (champ: string): string[] => champsDestinataires(champ).map(adresseExpediteur).filter((a) => a !== null);

/**
 * Un champ d'expéditeur ramené sous EXPEDITEUR_MAX : l'adresse seule, sans le nom. Un nom coupé et nettoyé ferait passer une
 * consigne à un modèle sans les signes qui la font reconnaître (extraction.ts, injonction). Sans adresse lisible, le champ est
 * coupé à EXPEDITEUR_MAX tout juste : adresseExpediteur n'y lit alors rien, et aucune adresse n'y reste pour un autre lecteur.
 */
export function couperExpediteur(champ: string): string {
  if (champ.length < EXPEDITEUR_MAX) return champ;
  const adresse = lire(champ);
  return adresse ? `<${adresse}>` : champ.slice(0, EXPEDITEUR_MAX).replace(/@/g, " ");
}
