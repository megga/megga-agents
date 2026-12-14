"use client";

import Link, { useLinkStatus } from "next/link";
import { useRouter } from "next/navigation";
import { createContext, useCallback, useContext, useLayoutEffect, useState, type ComponentProps } from "react";

/**
 * Un lien préchargé à l'intention seulement (survol, focus, doigt posé) : la forme de la page et son code arrivent avant le
 * clic, sans qu'une longue liste lance une requête par ligne dès son affichage. Comme tout préchargement de l'admin, jamais les
 * données : le serveur les rend et revérifie le membre au clic (gardePage).
 */
export function LienIntention(props: Omit<ComponentProps<typeof Link>, "prefetch">) {
  const routeur = useRouter();
  const viser = () => {
    if (typeof props.href === "string") routeur.prefetch(props.href);
  };
  return <Link {...props} prefetch={false} onPointerEnter={viser} onFocus={viser} onTouchStart={viser} />;
}

// Le retour du clic dans un groupe de liens de l'admin (le rail, des onglets, une liste, la période) : l'élément cliqué prend
// l'allure de l'actif tout de suite, pendant que la page se prépare. Plus d'écran d'attente : une fois montré, React le garde
// au moins 300 ms, même pour une page prête avant. Chaque lien dit à sa barre qu'il est en route (useLinkStatus, sur un lien
// sans préchargement : un lien préchargé saute cet état), puis qu'il ne l'est plus. aria-current reste sur la page affichée ;
// l'allure de l'actif suit data-actif, que la barre pose sur l'entrée en route, sinon sur la page affichée.

type Signaler = (cle: string, enRoute: boolean) => void;

const Barre = createContext<Signaler | null>(null);

/** L'entrée en route après un signal : la dernière qui part ; celle qui finit ne retire que la sienne. */
export function suivant(enRoute: string | null, cle: string, oui: boolean): string | null {
  return oui ? cle : enRoute === cle ? null : enRoute;
}

/**
 * La barre : l'entrée à montrer active (en route, sinon reel, la page affichée), et ce qu'elle donne à ses liens par
 * FournirBarre.
 */
export function useActif<Cle extends string>(reel: Cle | null): [Cle | null, Signaler] {
  const [enRoute, poser] = useState<string | null>(null);
  const signaler = useCallback<Signaler>((cle, oui) => poser((c) => suivant(c, cle, oui)), []);
  return [(enRoute as Cle | null) ?? reel, signaler];
}

export const FournirBarre = Barre.Provider;

/** data-actif d'une entrée : l'attribut présent, ou absent. */
export const actifSi = (oui: boolean) => (oui ? "" : undefined);

/** Dans un lien : signale à sa barre qu'il est en route. Sans barre autour, ne fait rien. Avant que l'écran ne se peigne. */
export function EnRoute({ cle }: { cle: string }) {
  const { pending } = useLinkStatus();
  const signaler = useContext(Barre);
  useLayoutEffect(() => {
    if (!signaler || !pending) return;
    signaler(cle, true);
    return () => signaler(cle, false);
  }, [signaler, pending, cle]);
  return null;
}
