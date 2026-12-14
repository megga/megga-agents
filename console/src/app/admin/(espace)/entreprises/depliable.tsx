"use client";

import { Children, useState } from "react";
import { TE } from "@/lib/admin/textes-entreprises";

// Les trois premières lignes d'un panneau du dossier, puis « Tout voir » (toile, .ken-plus) qui montre les autres dans le
// panneau ; la liste défile alors dans sa hauteur, le dossier ne grandit pas d'autant.
export function Depliable({ children, classe, avant }: { children: React.ReactNode; classe?: string; avant?: React.ReactNode }) {
  const [tout, setTout] = useState(false);
  const lignes = Children.toArray(children);
  return (
    <>
      <div className={(classe ?? "") + (tout ? " ken-deplie" : "")}>
        {avant}
        {tout ? lignes : lignes.slice(0, 3)}
      </div>
      {!tout && lignes.length > 3 && (
        <button type="button" className="ko-lien ken-tout" onClick={() => setTout(true)}>
          {TE.toutVoir}
        </button>
      )}
    </>
  );
}
