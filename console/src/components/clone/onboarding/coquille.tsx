"use client";

import { useEffect, useLayoutEffect, useRef, useSyncExternalStore } from "react";
import { poppins } from "@/app/admin/police";
import { LogoMegga } from "@/components/admin/logo-megga";
import { TC } from "@/lib/textes-clone";

// La coquille commune de l'onboarding K (pré-production validée par Julien le 20.12.2026) : le dégradé sur tout l'écran, le
// logo dedans, la liste des étapes à gauche, puis la colonne de droite (le titre, la carte blanche, son pied fixe). Clair
// seulement. Les mesures et les couleurs sont dans onboarding.css (variables --ob-*). Sur un téléphone (moins de 960 px), la
// liste reste pour les lecteurs d'écran, masquée, et ses étapes ne sont plus des boutons. Chaque écran entre par sa colonne
// (260 ms) ; à chaque écran, son titre prend le focus et l'onglet prend le nom de l'étape.

export type Panneau = "rose" | "eau" | "lilas";

/** Les icônes Font Awesome 6 Solid de la pré-production (CC BY 4.0, MENTIONS.md), dans leur cadre. */
const FA = {
  flecheDroite: ["0 0 448 512", "M438.6 278.6c12.5-12.5 12.5-32.8 0-45.3l-160-160c-12.5-12.5-32.8-12.5-45.3 0s-12.5 32.8 0 45.3L338.8 224 32 224c-17.7 0-32 14.3-32 32s14.3 32 32 32l306.7 0L233.4 393.4c-12.5 12.5-12.5 32.8 0 45.3s32.8 12.5 45.3 0l160-160z"],
  coche: ["0 0 448 512", "M438.6 105.4c12.5 12.5 12.5 32.8 0 45.3l-256 256c-12.5 12.5-32.8 12.5-45.3 0l-128-128c-12.5-12.5-12.5-32.8 0-45.3s32.8-12.5 45.3 0L160 338.7 393.4 105.4c12.5-12.5 32.8-12.5 45.3 0z"],
  moins: ["0 0 448 512", "M432 256c0 17.7-14.3 32-32 32L48 288c-17.7 0-32-14.3-32-32s14.3-32 32-32l352 0c17.7 0 32 14.3 32 32z"],
  enveloppe: ["0 0 512 512", "M48 64C21.5 64 0 85.5 0 112c0 15.1 7.1 29.3 19.2 38.4L236.8 313.6c11.4 8.5 27 8.5 38.4 0L492.8 150.4c12.1-9.1 19.2-23.3 19.2-38.4c0-26.5-21.5-48-48-48L48 64zM0 176L0 384c0 35.3 28.7 64 64 64l384 0c35.3 0 64-28.7 64-64l0-208L294.4 339.2c-22.8 17.1-54 17.1-76.8 0L0 176z"],
  chevronBas: ["0 0 512 512", "M233.4 406.6c12.5 12.5 32.8 12.5 45.3 0l192-192c12.5-12.5 12.5-32.8 0-45.3s-32.8-12.5-45.3 0L256 338.7 86.6 169.4c-12.5-12.5-32.8-12.5-45.3 0s-12.5 32.8 0 45.3l192 192z"],
  croix: ["0 0 384 512", "M342.6 150.6c12.5-12.5 12.5-32.8 0-45.3s-32.8-12.5-45.3 0L192 210.7 86.6 105.4c-12.5-12.5-32.8-12.5-45.3 0s-12.5 32.8 0 45.3L146.7 256 41.4 361.4c-12.5 12.5-12.5 32.8 0 45.3s32.8 12.5 45.3 0L192 301.3 297.4 406.6c12.5 12.5 32.8 12.5 45.3 0s12.5-32.8 0-45.3L237.3 256 342.6 150.6z"],
  plus: ["0 0 448 512", "M256 80c0-17.7-14.3-32-32-32s-32 14.3-32 32l0 144L48 224c-17.7 0-32 14.3-32 32s14.3 32 32 32l144 0 0 144c0 17.7 14.3 32 32 32s32-14.3 32-32l0-144 144 0c17.7 0 32-14.3 32-32s-14.3-32-32-32l-144 0 0-144z"],
  loupe: ["0 0 512 512", "M416 208c0 45.9-14.9 88.3-40 122.7L502.6 457.4c12.5 12.5 12.5 32.8 0 45.3s-32.8 12.5-45.3 0L330.7 376c-34.4 25.2-76.8 40-122.7 40C93.1 416 0 322.9 0 208S93.1 0 208 0S416 93.1 416 208zM208 352a144 144 0 1 0 0-288 144 144 0 1 0 0 288z"],
  // Les informations de l'écran 8 (lot O6) : le premier prélèvement, le rappel, la résiliation.
  calendrier: ["0 0 448 512", "M128 0c17.7 0 32 14.3 32 32l0 32 128 0 0-32c0-17.7 14.3-32 32-32s32 14.3 32 32l0 32 48 0c26.5 0 48 21.5 48 48l0 48L0 160l0-48C0 85.5 21.5 64 48 64l48 0 0-32c0-17.7 14.3-32 32-32zM0 192l448 0 0 272c0 26.5-21.5 48-48 48L48 512c-26.5 0-48-21.5-48-48L0 192zm80 64c-8.8 0-16 7.2-16 16l0 96c0 8.8 7.2 16 16 16l96 0c8.8 0 16-7.2 16-16l0-96c0-8.8-7.2-16-16-16l-96 0z"],
  cloche: ["0 0 448 512", "M224 0c-17.7 0-32 14.3-32 32l0 19.2C119 66 64 130.6 64 208l0 18.8c0 47-17.3 92.4-48.5 127.6l-7.4 8.3c-8.4 9.4-10.4 22.9-5.3 34.4S19.4 416 32 416l384 0c12.6 0 24-7.4 29.2-18.9s3.1-25-5.3-34.4l-7.4-8.3C401.3 319.2 384 273.9 384 226.8l0-18.8c0-77.4-55-142-128-156.8L256 32c0-17.7-14.3-32-32-32zm45.3 493.3c12-12 18.7-28.3 18.7-45.3l-64 0-64 0c0 17 6.7 33.3 18.7 45.3s28.3 18.7 45.3 18.7s33.3-6.7 45.3-18.7z"],
  sortie: ["0 0 512 512", "M502.6 278.6c12.5-12.5 12.5-32.8 0-45.3l-128-128c-12.5-12.5-32.8-12.5-45.3 0s-12.5 32.8 0 45.3L402.7 224 192 224c-17.7 0-32 14.3-32 32s14.3 32 32 32l210.7 0-73.4 73.4c-12.5 12.5-12.5 32.8 0 45.3s32.8 12.5 45.3 0l128-128zM160 96c17.7 0 32-14.3 32-32s-14.3-32-32-32L96 32C43 32 0 75 0 128L0 384c0 53 43 96 96 96l64 0c17.7 0 32-14.3 32-32s-14.3-32-32-32l-64 0c-17.7 0-32-14.3-32-32l0-256c0-17.7 14.3-32 32-32l64 0z"],
  // L'application et les codes de secours, à l'étape de sécurité.
  mobile: ["0 0 384 512", "M16 64C16 28.7 44.7 0 80 0H304c35.3 0 64 28.7 64 64V448c0 35.3-28.7 64-64 64H80c-35.3 0-64-28.7-64-64V64zM144 448c0 8.8 7.2 16 16 16h64c8.8 0 16-7.2 16-16s-7.2-16-16-16H160c-8.8 0-16 7.2-16 16zM304 64H80V384H304V64z"],
  page: ["0 0 384 512", "M64 0C28.7 0 0 28.7 0 64V448c0 35.3 28.7 64 64 64H320c35.3 0 64-28.7 64-64V160H256c-17.7 0-32-14.3-32-32V0H64zM256 0V128H384L256 0zM112 256H272c8.8 0 16 7.2 16 16s-7.2 16-16 16H112c-8.8 0-16-7.2-16-16s7.2-16 16-16zm0 64H272c8.8 0 16 7.2 16 16s-7.2 16-16 16H112c-8.8 0-16-7.2-16-16s7.2-16 16-16zm0 64H272c8.8 0 16 7.2 16 16s-7.2 16-16 16H112c-8.8 0-16-7.2-16-16s7.2-16 16-16z"],
  // La dictée de l'écran 3 (lot O4) : le micro, et le micro barré (refusé ou absent).
  micro: ["0 0 384 512", "M192 0C139 0 96 43 96 96l0 160c0 53 43 96 96 96s96-43 96-96l0-160c0-53-43-96-96-96zM64 216c0-13.3-10.7-24-24-24s-24 10.7-24 24l0 40c0 89.1 66.2 162.7 152 174.4l0 33.6-48 0c-13.3 0-24 10.7-24 24s10.7 24 24 24l72 0 72 0c13.3 0 24-10.7 24-24s-10.7-24-24-24l-48 0 0-33.6c85.8-11.7 152-85.3 152-174.4l0-40c0-13.3-10.7-24-24-24s-24 10.7-24 24l0 40c0 70.7-57.3 128-128 128s-128-57.3-128-128l0-40z"],
  microBarre: ["0 0 640 512", "M38.8 5.1C28.4-3.1 13.3-1.2 5.1 9.2S-1.2 34.7 9.2 42.9l592 464c10.4 8.2 25.5 6.3 33.7-4.1s6.3-25.5-4.1-33.7L472.1 344.7c15.2-26 23.9-56.3 23.9-88.7l0-40c0-13.3-10.7-24-24-24s-24 10.7-24 24l0 40c0 21.2-5.1 41.1-14.2 58.7L416 300.8 416 96c0-53-43-96-96-96s-96 43-96 96l0 54.3L38.8 5.1zM344 430.4c20.4-2.8 39.7-9.1 57.3-18.2l-43.1-33.9C346.1 382 333.3 384 320 384c-70.7 0-128-57.3-128-128l0-8.7L144.7 210c-.5 1.9-.7 3.9-.7 6l0 40c0 89.1 66.2 162.7 152 174.4l0 33.6-48 0c-13.3 0-24 10.7-24 24s10.7 24 24 24l72 0 72 0c13.3 0 24-10.7 24-24s-10.7-24-24-24l-48 0 0-33.6z"],
  // La clé d'accès, à la connexion.
  cle: ["0 0 512 512", "M336 352c97.2 0 176-78.8 176-176S433.2 0 336 0S160 78.8 160 176c0 18.7 2.9 36.8 8.3 53.7L7 391c-4.5 4.5-7 10.6-7 17v80c0 13.3 10.7 24 24 24h80c13.3 0 24-10.7 24-24V448h40c13.3 0 24-10.7 24-24V384h40c6.4 0 12.5-2.5 17-7l33.3-33.3c16.9 5.4 35 8.3 53.7 8.3zM376 96a40 40 0 1 1 0 80 40 40 0 1 1 0-80z"],
} as const;
export type NomFa = keyof typeof FA;

export function Fa({ nom, className }: { nom: NomFa; className?: string }) {
  const [cadre, trace] = FA[nom];
  return (
    <svg viewBox={cadre} aria-hidden="true" focusable="false" className={className}>
      <path d={trace} />
    </svg>
  );
}

/** Le téléphone de la pré-production : moins de 960 px de large. */
const TELEPHONE = "(max-width: 959px)";

/**
 * La page : le dégradé, le logo, la liste des étapes, et la colonne de l'écran (children). `aller(k)` : l'étape k, faite, mène
 * à son écran (null : elle n'est pas cliquable, comme la connexion une fois le compte créé, ou une question après l'envoi).
 * Avant la lecture du navigateur, `children` est vide : la page ne montre que son fond et son dégradé. La connexion n'a pas
 * d'étapes : sans `liste`, `onglet` donne le nom de l'onglet.
 */
export function Coquille({ liste = [], ici = 0, onglet, passees, aller, panneau, children }: {
  liste?: readonly string[];
  onglet?: string;
  /** Les étapes passées sans réponse (leur place dans la liste) : un tiret, « passée » pour les lecteurs d'écran. */
  passees?: readonly number[];
  /** L'étape de l'écran, dans la liste (0 : la première). */
  ici?: number;
  aller?: (k: number) => (() => void) | null;
  panneau: Panneau;
  children?: React.ReactNode;
}) {
  // Ce qui s'ouvre hors de la page (une liste, une fenêtre) prend la palette et la police de la coquille.
  useEffect(() => {
    const racine = document.documentElement;
    racine.classList.add("onboarding-actif", poppins.variable);
    return () => racine.classList.remove("onboarding-actif", poppins.variable);
  }, []);
  // L'onglet prend le nom de l'étape (« Votre métier | MEGGA »). Le titre que Next pose pour l'adresse du serveur (l'adresse
  // seule, puis un écran poussé dans l'historique sans requête) peut arriver après : il est remis tant que l'écran reste.
  const nom = onglet ?? liste[ici];
  useEffect(() => {
    if (!nom) return;
    const voulu = TC.onboarding.titreOnglet(nom);
    const poser = () => {
      if (document.title !== voulu) document.title = voulu;
    };
    poser();
    const tete = new MutationObserver(poser);
    tete.observe(document.head, { subtree: true, childList: true, characterData: true });
    return () => tete.disconnect();
  }, [nom]);
  return (
    <div className={`onboarding ${poppins.variable}`}>
      <div className={`ob-panneau ob-${panneau}`}>
        <LogoMegga className="ob-logo" />
      </div>
      {liste.length > 0 && <Etapes liste={liste} ici={ici} passees={passees} aller={aller} />}
      {children}
    </div>
  );
}

/** Le téléphone, lu dans le navigateur (le serveur dessine l'ordinateur) : ses étapes faites ne sont pas des boutons. */
const suivreTelephone = (prevenir: () => void) => {
  const m = window.matchMedia(TELEPHONE);
  m.addEventListener("change", prevenir);
  return () => m.removeEventListener("change", prevenir);
};
const useTelephone = () => useSyncExternalStore(suivreTelephone, () => window.matchMedia(TELEPHONE).matches, () => false);

function Etapes({ liste, ici, passees = [], aller }: {
  liste: readonly string[];
  ici: number;
  passees?: readonly number[];
  aller?: (k: number) => (() => void) | null;
}) {
  const tel = useTelephone();
  return (
    <nav aria-label={TC.onboarding.etapes}>
      <ol className="ob-etapes">
        {liste.map((n, k) => {
          const passee = passees.includes(k);
          const ic = k === ici ? "flecheDroite" : k < ici && !passee ? "coche" : "moins";
          const icone = (
            <span className="ob-ic">
              <Fa nom={ic} />
            </span>
          );
          if (k === ici)
            return (
              <li key={n}>
                <span className="ob-ici" aria-current="step">
                  {icone}
                  {n}
                </span>
              </li>
            );
          if (k < ici) {
            const etat = <span className="ob-cache"> {passee ? TC.onboarding.passee : TC.onboarding.fait}</span>;
            const va = tel ? null : (aller?.(k) ?? null);
            return (
              <li key={n}>
                {va ? (
                  <button type="button" className="ob-fait" onClick={va}>
                    {icone}
                    {n}
                    {etat}
                  </button>
                ) : (
                  <span className="ob-fait-fixe">
                    {icone}
                    {n}
                    {etat}
                  </span>
                )}
              </li>
            );
          }
          return (
            <li key={n}>
              <span>
                {icone}
                {n}
              </span>
            </li>
          );
        })}
      </ol>
    </nav>
  );
}

/**
 * Le pouce dessiné d'une zone qui défile (la pré-production, suivre) : caché quand rien ne déborde ; sa piste fait la hauteur
 * moins 16 px, sa taille suit la part visible (24 px au moins). Recalculé au défilement et à chaque changement de taille.
 * `clavier` à false : la zone n'a pas d'arrêt à elle, ce qu'elle contient se parcourt déjà (les raisons d'un départ).
 */
export function usePouce(clavier = true) {
  const zone = useRef<HTMLDivElement | null>(null);
  const pouce = useRef<HTMLSpanElement | null>(null);
  useLayoutEffect(() => {
    const el = zone.current;
    const p = pouce.current;
    if (!el || !p) return;
    const suivre = () => {
      const H = el.clientHeight;
      const S = el.scrollHeight;
      // Une zone qui déborde se parcourt aussi au clavier (WCAG 2.1.1) : elle prend un arrêt de tabulation, rien sinon.
      if (S - H < 1) {
        el.removeAttribute("tabindex");
        return p.classList.remove("ob-vu");
      }
      if (clavier) el.tabIndex = 0;
      const piste = H - 16;
      const haut = Math.max(24, (piste * H) / S);
      p.style.height = `${haut}px`;
      p.style.top = `${el.offsetTop + 8 + ((piste - haut) * el.scrollTop) / (S - H)}px`;
      p.classList.add("ob-vu");
    };
    suivre();
    el.addEventListener("scroll", suivre, { passive: true });
    const taille = new ResizeObserver(suivre);
    taille.observe(el);
    const enfants = () => {
      for (const c of Array.from(el.children)) taille.observe(c);
    };
    enfants();
    // Un contenu qui change (une liste filtrée, une erreur) : le pouce se refait, les nouveaux enfants sont suivis.
    const changements = new MutationObserver(() => {
      enfants();
      suivre();
    });
    changements.observe(el, { childList: true, subtree: true, characterData: true });
    return () => {
      el.removeEventListener("scroll", suivre);
      taille.disconnect();
      changements.disconnect();
    };
  }, [clavier]);
  return { zone, pouce };
}

/**
 * La colonne d'un écran : le titre (h1, qui prend le focus à l'arrivée), la carte blanche, son contenu qui défile avec le
 * pouce dessiné, et son pied fixe. `haute` : la carte de 468 px fixes (Votre métier). `envoyer` : la carte est un formulaire
 * (Entrée dans un champ le soumet ; le bouton du pied aussi). `focus` : l'identifiant du champ qui prend la main à l'arrivée,
 * à la place du titre (un code, une adresse à taper).
 */
export function Ecran({ titre, focus, haute = false, pied, envoyer, children }: {
  titre: string;
  focus?: string;
  haute?: boolean;
  pied?: React.ReactNode;
  envoyer?: (e: React.FormEvent<HTMLFormElement>) => void;
  children: React.ReactNode;
}) {
  const h1 = useRef<HTMLHeadingElement | null>(null);
  const { zone, pouce } = usePouce();
  // À chaque écran, le titre (ou son champ) prend la main : un lecteur d'écran lit le nouvel écran.
  useLayoutEffect(() => {
    ((focus && document.getElementById(focus)) || h1.current)?.focus({ preventScroll: true });
  }, [focus]);
  const corps = (
    <>
      <div ref={zone} className="ob-contenu">
        {children}
      </div>
      <span ref={pouce} className="ob-pouce" aria-hidden="true" />
      {pied}
    </>
  );
  return (
    <main className={`ob-col${haute ? " ob-haute" : ""}`} data-premiers-pas>
      <h1 ref={h1} tabIndex={-1} className="ob-titre">
        {titre}
      </h1>
      {envoyer ? (
        <form className="ob-carte" onSubmit={envoyer} noValidate={false}>
          {corps}
        </form>
      ) : (
        <div className="ob-carte">{corps}</div>
      )}
    </main>
  );
}

/** Un titre coupé au sens : « de » reste avec le mot qui le suit (« Mot de passe » puis « oublié », « Code » puis « de connexion »). */
export const titreLie = (titre: string) => titre.replace(/ de (?=\S)/g, " de\u00a0");

/**
 * Le pied fixe de la carte : le lien discret à gauche, puis à droite « Passer » (ou le geste second) et le bouton plein.
 * `renvoi` : trois actions (la vérification), deux lignes sur un téléphone ; `long` : les deux liens n'y tiennent pas côte à côte
 * (le code de connexion), le geste second passe au-dessus.
 */
export function Pied({ gauche, passer, renvoi = false, long = false, children }: { gauche?: React.ReactNode; passer?: React.ReactNode; renvoi?: boolean; long?: boolean; children?: React.ReactNode }) {
  return (
    <div className={`ob-pied${renvoi ? " ob-renvoi" : ""}${long ? " ob-long" : ""}`}>
      {gauche}
      <span className="ob-groupe">
        {passer}
        {children}
      </span>
    </div>
  );
}

/** Un lien discret du pied (« Passer », « Déjà un compte ? »…) : un bouton, ou un lien quand `href` est donné. */
export function LienDiscret({ href, onClick, disabled, children }: { href?: string; onClick?: () => void; disabled?: boolean; children: React.ReactNode }) {
  if (href)
    return (
      <a href={href} className="ob-lien">
        {children}
      </a>
    );
  return (
    // Pris (un envoi en cours) : aria-disabled et non disabled, pour que le focus reste sur le bouton (WCAG 2.4.3).
    <button type="button" className="ob-lien" aria-disabled={disabled || undefined} onClick={() => !disabled && onClick?.()}>
      {children}
    </button>
  );
}

/**
 * Le bouton plein du pied. `eteint` : le bouton attend (la pré-production, .btn.off) ; atteignable au clavier, son clic ne fait
 * rien (aria-disabled), ni Entrée dans un champ du formulaire. `occupe` : un envoi en cours ; le bouton garde le focus
 * (aria-busy), son clic ne fait rien.
 */
export function Bouton({ type = "button", eteint = false, occupe = false, second = false, large = false, onClick, children, ...reste }: {
  type?: "button" | "submit";
  eteint?: boolean;
  occupe?: boolean;
  second?: boolean;
  large?: boolean;
  onClick?: () => void;
  children: React.ReactNode;
} & Omit<React.ButtonHTMLAttributes<HTMLButtonElement>, "type" | "onClick" | "children">) {
  return (
    <button
      {...reste}
      type={type}
      aria-disabled={eteint || occupe || undefined}
      aria-busy={occupe || undefined}
      className={`ob-btn${second ? " ob-second" : ""}${large ? " ob-large" : ""}${eteint ? " ob-off" : ""}${reste.className ? ` ${reste.className}` : ""}`}
      onClick={(e) => {
        if (eteint || occupe) return e.preventDefault();
        onClick?.();
      }}
    >
      {children}
    </button>
  );
}
