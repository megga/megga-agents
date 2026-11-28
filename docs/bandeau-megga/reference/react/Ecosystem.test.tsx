import { renderToString } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { ContentContext, type Content } from '@/content';
import { en } from '@/content/en';
import { fr } from '@/content/fr';
import { ORDER, SOCIAL, type SiteKey } from '@/ecosystem';
import { Ecosystem } from './Ecosystem';

const render = (content: Content, current: SiteKey) =>
  renderToString(
    <ContentContext.Provider value={content}>
      <Ecosystem current={current} />
    </ContentContext.Provider>,
  );

/** La ligne « L'écosystème », seule : la marque mène aussi à megga.dev. */
const sitesLine = (html: string) => html.slice(html.indexOf('eco__sites'), html.indexOf('eco__reach'));

describe('le bandeau MEGGA', () => {
  it('montre les autres sites, jamais celui où l’on est', () => {
    for (const current of ORDER) {
      const line = sitesLine(render(fr, current));
      for (const key of ORDER) {
        expect(line.includes(`href="https://megga.${key}"`), `megga.${key} vu depuis megga.${current}`).toBe(
          key !== current,
        );
      }
    }
  });

  it('ouvre la messagerie avec un objet qui nomme le site', () => {
    expect(render(fr, 'sh')).toContain('href="mailto:contact@megga.dev?subject=Prise%20de%20contact%20depuis%20megga.sh"');
    expect(render(en, 'sh')).toContain('href="mailto:contact@megga.dev?subject=Contact%20from%20megga.sh"');
  });

  it('mène aux comptes de MEGGA, chacun nommé pour les lecteurs d’écran', () => {
    const html = render(fr, 'sh');
    for (const s of SOCIAL) expect(html).toContain(`href="${s.href}" target="_blank" rel="noopener me" aria-label="${s.name}"`);
  });

  it('marque la langue de la page', () => {
    expect(render(fr, 'sh')).toMatch(/hrefLang="fr" lang="fr" aria-current="true"/i);
    expect(render(en, 'sh')).toMatch(/hrefLang="en" lang="en" aria-current="true"/i);
  });

  it('ne pose aucun style en ligne, que la politique du site refuse', () => {
    expect(render(fr, 'sh')).not.toContain('style=');
    expect(render(en, 'sh')).not.toContain('style=');
  });
});
