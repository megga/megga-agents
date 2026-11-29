/** La clé secrète lisible d'une adresse otpauth:// (pour la saisir à la main dans une application), par groupes de quatre. */
export function cleDe(uri: string): string {
  const secret = new URL(uri).searchParams.get("secret") ?? "";
  return secret.replace(/(.{4})/g, "$1 ").trim();
}
