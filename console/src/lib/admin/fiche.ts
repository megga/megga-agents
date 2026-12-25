import { Refus } from "@/lib/agents";
import { DEVISES, deviseDe, type Devise } from "./argent-devises";
import { estObjet } from "./champs";
import { decoderBase64, imageReconnue, type TypePhoto } from "./photo";
import { TA } from "./textes";

// La fiche de l'entreprise et son logo, rangés dans l'atelier (atelier/fiche.py) hors de la configuration de l'agent : les
// changer ne crée aucune version. L'atelier valide chaque champ et rend ses refus champ par champ ; ici, le corps doit être
// un objet, et le logo est vérifié avant de partir (type, octets, taille), comme la photo d'un compte (photo.ts).

/** Les champs de la fiche, dans l'ordre de l'atelier. */
export const CHAMPS_FICHE = [
  "numero_entreprise",
  "tva",
  "responsable_nom",
  "responsable_email",
  "responsable_telephone",
  "site",
  "adresse",
  "code_postal",
  "ville",
  "devise",
] as const;
export type ChampFiche = (typeof CHAMPS_FICHE)[number];
/** Ceux que portent les factures d'une entreprise (atelier/routes_facturation.py, FACTURATION). */
export const CHAMPS_FACTURATION = ["responsable_email", "adresse", "code_postal", "ville", "tva"] as const satisfies readonly ChampFiche[];
/**
 * La fiche telle que l'atelier la rend. devise (07.12.2026) : celle de ses factures, recharges et avoirs, "CHF", "EUR" ou
 * "USD" ; null (ou absente d'un atelier d'avant) : celle du catalogue d'avant, sinon celle de son pays (deviseDeLaFiche).
 */
export type FicheEntreprise = Record<Exclude<ChampFiche, "devise">, string | null> & { devise?: Devise | null };

/** La devise de l'entreprise : celle de sa fiche, sinon celle du catalogue d'avant, sinon celle de son pays (argent-devises.ts). */
export const deviseDeLaFiche = (fiche: Pick<FicheEntreprise, "devise"> | null | undefined, pays: string | null | undefined, catalogue: string | null | undefined): Devise =>
  deviseDe(fiche?.devise, pays, catalogue);
/** Ce qu'on sait du logo sans ses octets ; version change avec l'image (l'adresse la porte, ?v=). */
export type LogoEntreprise = { type: TypePhoto; octets: number; version: string };

/** Le plafond de l'atelier (atelier/fiche.py, LOGO_MAX_OCTETS). */
export const LOGO_MAX_OCTETS = 512 * 1024;

/**
 * Ce que le journal garde d'un changement de la fiche : les noms des champs donnés, jamais leurs valeurs (un nom, un e-mail),
 * sauf la devise, qui n'est pas une donnée personnelle (CHF, EUR, USD, ou null vidée ; une autre valeur, que l'atelier refuse,
 * n'est pas notée).
 */
export function detailFiche(corps: unknown): { champs: string[]; devise?: Devise | null } | null {
  if (!estObjet(corps)) return null;
  const champs = Object.keys(corps).filter((k): k is ChampFiche => (CHAMPS_FICHE as readonly string[]).includes(k));
  const d = corps.devise;
  if (d === null || d === "") return { champs, devise: null };
  return (DEVISES as readonly unknown[]).includes(d) ? { champs, devise: d as Devise } : { champs };
}

/** Le corps d'un changement de la fiche : un objet, sinon 400 ; ses champs, l'atelier les juge. */
export function lireFiche(corps: unknown): Record<string, unknown> {
  if (!estObjet(corps)) throw new Refus(400, TA.corpsObjet);
  return corps;
}

/** Le logo envoyé ({ type, donnees en base64 }) : 413 trop lourd, 400 s'il n'est pas une image WebP, JPEG ou PNG. */
export function lireLogo(corps: unknown): { type: TypePhoto; donnees: string } {
  if (!estObjet(corps) || typeof corps.type !== "string" || typeof corps.donnees !== "string") throw new Refus(400, TA.logoInvalide);
  const octets = decoderBase64(corps.donnees, LOGO_MAX_OCTETS, TA.logoTropLourd, TA.logoInvalide);
  if (!imageReconnue(octets, corps.type)) throw new Refus(400, TA.logoInvalide);
  return { type: corps.type, donnees: corps.donnees };
}
