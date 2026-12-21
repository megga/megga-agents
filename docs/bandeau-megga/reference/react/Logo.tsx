import logo from '../../../design/megga-logo.svg?raw';

/** Le logotype MEGGA, dans la couleur du texte qui l'entoure. */
export function Logo({ className, title = 'MEGGA' }: { className?: string; title?: string }) {
  const inner = logo.replace(/^[\s\S]*?<svg[^>]*>/, '').replace(/<\/svg>\s*$/, '');
  return (
    <svg
      className={className}
      viewBox="0 0 1920 419"
      role="img"
      aria-label={title}
      dangerouslySetInnerHTML={{ __html: inner }}
    />
  );
}
