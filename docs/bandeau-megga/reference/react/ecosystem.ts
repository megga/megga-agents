/**
 * Les sites de MEGGA et ce que le bandeau commun montre en pied de chaque page.
 *
 * Les quatre domaines, décidés par Thomas le 26 novembre 2026 :
 * - megga.dev : MEGGA comme éditeur de logiciels (réalisations, équipe, contact,
 *   pages légales) ;
 * - megga.sh : le Shield, le pitch public et le service ;
 * - megga.ai : les agents et les clones ;
 * - megga.io : les services pour l'ère de l'IA (Unmark, Unlist…).
 *
 * Chaque site montre les autres, jamais lui-même (`others`). Seules les adresses
 * vivent ici ; les mots sont dans content/fr.ts et content/en.ts (`ecosystem`).
 * Ce fichier est la source du bandeau : les autres sites le reprennent tel quel.
 */

export type SiteKey = 'dev' | 'sh' | 'ai' | 'io';

/** L'ordre est le même sur tous les sites : on retrouve chaque domaine à sa place. */
export const ORDER: readonly SiteKey[] = ['dev', 'sh', 'ai', 'io'];

export const SITES: Record<SiteKey, { tld: string; url: string }> = {
  dev: { tld: 'dev', url: 'https://megga.dev' },
  sh: { tld: 'sh', url: 'https://megga.sh' },
  ai: { tld: 'ai', url: 'https://megga.ai' },
  io: { tld: 'io', url: 'https://megga.io' },
};

/** Les sites à montrer depuis `current`, dans l'ordre commun. */
export function others(current: SiteKey): SiteKey[] {
  return ORDER.filter((key) => key !== current);
}

export const CONTACT = 'contact@megga.dev';

/** L'adresse de contact ; l'objet dit de quel site le visiteur écrit. */
export function mailto(subject: string): string {
  return `mailto:${CONTACT}?subject=${encodeURIComponent(subject)}`;
}

export type SocialId = 'youtube' | 'x' | 'github' | 'instagram';

/** Les comptes de MEGGA, donnés par Thomas le 27 novembre 2026. */
export const SOCIAL: readonly { id: SocialId; name: string; href: string }[] = [
  { id: 'youtube', name: 'YouTube', href: 'https://www.youtube.com/@meggainc/' },
  { id: 'x', name: 'X', href: 'https://x.com/meggainc' },
  { id: 'github', name: 'GitHub', href: 'https://github.com/megga' },
  { id: 'instagram', name: 'Instagram', href: 'https://www.instagram.com/meggainc/' },
];

export type LegalId = 'notice' | 'privacy' | 'cookies' | 'security' | 'status' | 'sitemap';

/**
 * Les pages légales, communes aux quatre sites et rassemblées sur megga.dev,
 * sauf l'état des services, qui est celui du Shield. Au 27 novembre 2026,
 * megga.dev/privacy (avec sa partie « Cookies ») et shield.megga.sh/etat
 * existent ; /legal, /security et /sitemap restent à publier sur megga.dev.
 */
export const LEGAL: readonly { id: LegalId; href: string }[] = [
  { id: 'notice', href: 'https://megga.dev/legal' },
  { id: 'privacy', href: 'https://megga.dev/privacy' },
  { id: 'cookies', href: 'https://megga.dev/privacy#cookies' },
  { id: 'security', href: 'https://megga.dev/security' },
  { id: 'status', href: 'https://shield.megga.sh/etat' },
  { id: 'sitemap', href: 'https://megga.dev/sitemap' },
];
