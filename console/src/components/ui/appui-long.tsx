"use client";

import { useEffect, useRef } from "react";
import { brancherAppui, DUREE_APPUI, type Gestes } from "@/lib/appui-long";

/**
 * Un bouton plein qui se tient 3 secondes et se remplit pendant l'appui (lib/appui-long.ts, app/appui.css). `className` : son
 * habit, celui de l'écran. `faire` : l'appui tenu ; `demander` : un clic qui ne peut pas être tenu (un lecteur d'écran).
 */
export function AppuiLong({ eteint = false, occupe = false, faire, demander, className, children }: {
  eteint?: boolean;
  occupe?: boolean;
  faire: () => void;
  demander: () => void;
  className: string;
  children: React.ReactNode;
}) {
  const bouton = useRef<HTMLButtonElement | null>(null);
  const gestes = useRef<Gestes>({ pret: false, faire, demander });
  useEffect(() => {
    gestes.current = { pret: !eteint && !occupe, faire, demander };
  });
  useEffect(() => (bouton.current ? brancherAppui(bouton.current, () => gestes.current) : undefined), []);
  return (
    <button
      ref={bouton}
      type="button"
      aria-disabled={eteint || occupe || undefined}
      aria-busy={occupe || undefined}
      className={`${className} appui`}
      style={{ "--appui-duree": `${DUREE_APPUI}ms` } as React.CSSProperties}
    >
      <span className="appui-plein" aria-hidden="true" />
      <span className="appui-mot">{children}</span>
    </button>
  );
}
