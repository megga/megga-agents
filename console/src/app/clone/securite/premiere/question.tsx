import { useLayoutEffect, useRef } from "react";

/**
 * Une question en titre (maquette du 22.12.2026) : 40 px, et sous elle une carte qui peut ne porter que ses actions
 * (`children` vide). Le reste est l'écran de la coquille (components/clone/onboarding/coquille.tsx, Ecran) ; ici rien ne
 * défile que la liste qu'on y met.
 */
export function Question({ titre, pied, envoyer, children }: { titre: React.ReactNode; pied: React.ReactNode; envoyer: () => void; children?: React.ReactNode }) {
  const h1 = useRef<HTMLHeadingElement | null>(null);
  useLayoutEffect(() => {
    h1.current?.focus({ preventScroll: true });
  }, []);
  return (
    <main className="ob-col">
      <h1 ref={h1} tabIndex={-1} className="ob-titre sc-question">
        {titre}
      </h1>
      <form
        className={`ob-carte${children ? "" : " sc-seul"}`}
        onSubmit={(e) => {
          e.preventDefault();
          envoyer();
        }}
      >
        {children && <div className="ob-contenu">{children}</div>}
        {pied}
      </form>
    </main>
  );
}

/** Une question coupée au sens : le verbe et son sujet ensemble, « votre clone ? » aussi ; le texte reste celui de textes-clone.ts. */
export const lier = (question: string): React.ReactNode =>
  question
    .replace(/ \?$/, "\u00a0?")
    .replace(/ (votre|vos|de) /g, " $1\u00a0")
    .split(/(\S+-vous)/)
    .map((m) => (m.endsWith("-vous") ? <span key={m} className="sc-uni">{m}</span> : m));
