"use client";

import { useState } from "react";
import { ChampRecherche } from "@/components/admin/pieces";
import { TV } from "@/lib/admin/textes-vue";

// « Tout voir » de la Vue d'ensemble (toile, Vue.dc.html) : la liste entière des outils appelés ou des pays des clients, avec
// sa recherche (sans tenir compte des accents ni des majuscules) ; la liste défile dans sa carte, l'écran ne grandit pas.

export type LigneToutVoir = { nom: string; nombre: string; image?: string | null };

const sansAccent = (t: string) => t.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();

/** Les lignes dont le nom contient la recherche, accents et majuscules ignorés. */
export function filtrerLignes(lignes: readonly LigneToutVoir[], recherche: string): LigneToutVoir[] {
  const q = sansAccent(recherche).trim();
  return q ? lignes.filter((l) => sansAccent(l.nom).includes(q)) : [...lignes];
}

export function ListeToutVoir({ titre, chercher, colonne, unite, lignes }: {
  titre: string;
  chercher: string;
  colonne: string;
  unite: string;
  lignes: LigneToutVoir[];
}) {
  const [q, setQ] = useState("");
  const vues = filtrerLignes(lignes, q);
  return (
    <div className="kv-pj-corps">
      <div className="kv-pj-pan">
        <div className="kv-barre">
          <ChampRecherche valeur={q} onChange={setQ} etiquette={chercher} indication={TV.chercher} />
        </div>
        <div className="kv-entete" aria-hidden>
          <span>{colonne}</span>
          <span>{unite}</span>
        </div>
        <ul className="kv-liste" aria-label={titre}>
          {vues.map((l) => (
            <li key={l.nom} className="kv-ligne">
              <span>
                {/* eslint-disable-next-line @next/next/no-img-element -- un drapeau rond de quelques octets, servi tel quel */}
                {l.image && <img className="kv-drap" src={l.image} alt="" />}
                {l.nom}
              </span>
              <span>{l.nombre}</span>
            </li>
          ))}
          {vues.length === 0 && <li className="kv-vide">{TV.aucunResultat}</li>}
        </ul>
      </div>
    </div>
  );
}
