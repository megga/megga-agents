import type { ReactNode } from 'react';
import { useContent, useView } from '@/content';
import { CONTACT, LEGAL, SITES, SOCIAL, mailto, others, type SiteKey, type SocialId } from '@/ecosystem';
import { typo } from '@/lib/typo';
import { Logo } from './Logo';
import '@/styles/ecosystem.css';

/** Les logos des réseaux, en une couleur (celle du texte autour), sur 24 × 24. */
const ICONS: Record<SocialId, ReactNode> = {
  youtube: (
    <path d="M23.498 6.186a3.016 3.016 0 0 0-2.122-2.136C19.505 3.545 12 3.545 12 3.545s-7.505 0-9.377.505A3.017 3.017 0 0 0 .502 6.186C0 8.07 0 12 0 12s0 3.93.502 5.814a3.016 3.016 0 0 0 2.122 2.136c1.871.505 9.376.505 9.376.505s7.505 0 9.377-.505a3.015 3.015 0 0 0 2.122-2.136C24 15.93 24 12 24 12s0-3.93-.502-5.814zM9.545 15.568V8.432L15.818 12l-6.273 3.568z" />
  ),
  x: <path d="M18.901 1.153h3.68l-8.04 9.19L24 22.846h-7.406l-5.8-7.584-6.638 7.584H.474l8.6-9.83L0 1.154h7.594l5.243 6.932ZM17.61 20.644h2.039L6.486 3.24H4.298Z" />,
  github: (
    <path d="M12 .297c-6.63 0-12 5.373-12 12 0 5.303 3.438 9.8 8.205 11.385.6.113.82-.258.82-.577 0-.285-.01-1.04-.015-2.04-3.338.724-4.042-1.61-4.042-1.61C4.422 18.07 3.633 17.7 3.633 17.7c-1.087-.744.084-.729.084-.729 1.205.084 1.838 1.236 1.838 1.236 1.07 1.835 2.809 1.305 3.495.998.108-.776.417-1.305.76-1.605-2.665-.3-5.466-1.332-5.466-5.93 0-1.31.465-2.38 1.235-3.22-.135-.303-.54-1.523.105-3.176 0 0 1.005-.322 3.3 1.23.96-.267 1.98-.399 3-.405 1.02.006 2.04.138 3 .405 2.28-1.552 3.285-1.23 3.285-1.23.645 1.653.24 2.873.12 3.176.765.84 1.23 1.91 1.23 3.22 0 4.61-2.805 5.625-5.475 5.92.42.36.81 1.096.81 2.22 0 1.606-.015 2.896-.015 3.286 0 .315.21.69.825.57C20.565 22.092 24 17.592 24 12.297c0-6.627-5.373-12-12-12" />
  ),
  instagram: (
    <>
      <rect className="eco__stroke" x="2.5" y="2.5" width="19" height="19" rx="5.5" />
      <circle className="eco__stroke" cx="12" cy="12" r="4.4" />
      <circle cx="17.6" cy="6.4" r="1.3" />
    </>
  ),
};

/**
 * Le bandeau MEGGA, en pied de chaque page de chacun des quatre sites : la
 * version compacte validée par Thomas le 27 novembre 2026.
 *
 * De haut en bas : le logotype (vers megga.dev), ce que fait MEGGA, son statut
 * à la C2PA ; la ligne « L'écosystème », qui mène aux autres sites, jamais à
 * celui où l'on est ; « Nous suivre » et les logos des comptes, puis l'adresse
 * de contact en bleu ; un espace franc, le filet, et le légal avec la langue.
 * Toujours sur l'encre, comme la barre du haut.
 */
export function Ecosystem({ current }: { current: SiteKey }) {
  const c = useContent();
  const e = c.ecosystem;
  const t = (text: string) => typo(text, c.lang);
  // La bascule reste sur la même page (accueil, deck ou brevets) : l'adresse de la
  // page courante vient du menu (`chrome.pages`), celle de l'autre langue de sa vue.
  const view = useView();
  const here = c.chrome.pages.find((page) => page.id === view)?.href ?? c.chrome.homeHref;
  const there = c.chrome.views[view].otherLangHref;
  const [frHref, enHref] = c.lang === 'fr' ? [here, there] : [there, here];

  return (
    <footer className="eco" data-tone="dark">
      <div className="eco__inner">
        <div className="eco__intro">
          <a className="eco__brand" href={SITES.dev.url} aria-label={e.brand}>
            <Logo className="eco__logo" />
          </a>
          <p className="eco__about">{t(e.about)}</p>
          <p className="eco__c2pa">{t(e.c2pa)}</p>
        </div>

        <nav className="eco__sites" aria-label={e.label}>
          <p className="eco__label">{t(e.label)}</p>
          <ul>
            {others(current).map((key) => (
              <li key={key}>
                <a href={SITES[key].url}>
                  <span className="eco__name">{t(e.sites[key])}</span>
                  <span className="eco__dom">
                    megga<b>.{SITES[key].tld}</b>
                  </span>
                </a>
              </li>
            ))}
          </ul>
        </nav>

        <div className="eco__reach">
          <div className="eco__follow">
            <p className="eco__label">{t(e.follow)}</p>
            <ul className="eco__social" aria-label={e.follow}>
              {SOCIAL.map((s) => (
                <li key={s.id}>
                  <a href={s.href} target="_blank" rel="noopener me" aria-label={s.name} title={s.name}>
                    <svg viewBox="0 0 24 24" aria-hidden="true" focusable="false">
                      {ICONS[s.id]}
                    </svg>
                  </a>
                </li>
              ))}
            </ul>
          </div>
          <a className="eco__mail" href={mailto(e.mailSubject)}>
            {CONTACT}
          </a>
        </div>

        <div className="eco__legal">
          <div className="eco__legal-left">
            <p className="eco__copy">{e.copyright}</p>
            <nav aria-label={e.legalLabel}>
              <ul>
                {LEGAL.map((l) => (
                  <li key={l.id}>
                    <a href={l.href}>{e.legal[l.id]}</a>
                  </li>
                ))}
              </ul>
            </nav>
          </div>
          <nav className="eco__lang" aria-label={e.langLabel}>
            <a href={frHref} hrefLang="fr" lang="fr" aria-current={c.lang === 'fr' ? 'true' : undefined}>
              FR
            </a>
            <a href={enHref} hrefLang="en" lang="en" aria-current={c.lang === 'en' ? 'true' : undefined}>
              EN
            </a>
          </nav>
        </div>
      </div>
    </footer>
  );
}
