"use client";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { Icone, type NomIcone } from "@/components/admin/icones";
import type { Groupes, Resultat } from "@/lib/admin/recherche";
import { adresses } from "@/lib/admin/sections";
import { TA } from "@/lib/admin/textes";
import { TS } from "@/lib/admin/textes-securite";
import { T } from "@/lib/textes";

// La recherche de la console (⌘K ; toile Console MEGGA, K-Recherche) : une fenêtre de 560, un champ, les résultats par
// groupes de 5 au plus (Entreprises, Clones, Membres, Journal, Réglages). Entrée ouvre le premier, Échap ferme, les accents
// ne comptent pas. Les entreprises, les membres et le journal viennent du serveur (api/admin/recherche), déjà bornés aux droits
// du membre. Un clone ne se cherche que par une valeur entière (son identifiant t_…, ou une adresse e-mail complète), une seule
// fois par valeur, après une pause de la frappe : chaque recherche est notée au journal et comptée (30 par heure). Les
// Réglages sont une liste fixe.

type Ligne = Omit<Resultat, "icone"> & { icone?: NomIcone; mono?: boolean };
type Groupe = { nom: string; res: Ligne[] };

const PAR_GROUPE = 5;
const sansAccents = (t: string) => t.normalize("NFD").replace(/[̀-ͯ]/g, "").toLocaleLowerCase("fr");

/** Une valeur entière qui peut désigner un clone : comme la route (lib/admin/clones.ts, lib/clone-support.ts). */
export function valeurClone(q: string): string | null {
  const t = q.trim();
  if (/^t_[A-Za-z0-9_-]{4,60}$/.test(t)) return t;
  const c = t.normalize("NFC").toLowerCase();
  return c.length <= 254 && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(c) ? c : null;
}

/** Les Réglages, fixes (toile) : le nom, où il se trouve, la page. */
function reglagesFixes(alertes: boolean): Ligne[] {
  const compte = "/admin/reglages/compte";
  const r: Ligne[] = [
    { nom: T.monCompte, sous: TA.reglages, lien: compte },
    { nom: TA.motDePasse, sous: T.monCompte, lien: compte },
    { nom: TS.titre, sous: T.monCompte, lien: compte },
    { nom: TS.cles, sous: T.monCompte, lien: compte },
    { nom: TA.apparence, sous: TA.reglages, lien: "/admin/reglages/apparence" },
  ];
  if (alertes) r.push({ nom: TA.alertes, sous: TA.reglages, lien: "/admin/reglages/alertes" }, { nom: TA.destinations, sous: TA.reglages, lien: "/admin/reglages/destinations" });
  return r.map((x) => ({ ...x, icone: "reglages" as const }));
}

export function Recherche({ ouvert, onFermer, alertes, clones: voitClones }: { ouvert: boolean; onFermer: () => void; alertes: boolean; clones: boolean }) {
  const [q, setQ] = useState("");
  const [serveur, setServeur] = useState<{ q: string; g: Groupes } | null>(null);
  const [clones, setClones] = useState<Map<string, string | null>>(() => new Map());
  const champ = useRef<HTMLInputElement>(null);
  const avant = useRef<Element | null>(null);

  // À l'ouverture, le champ prend la main ; à la fermeture, elle revient où elle était, et le champ se vide.
  useEffect(() => {
    if (!ouvert) return;
    avant.current = document.activeElement;
    champ.current?.focus();
    return () => {
      setQ("");
      setServeur(null);
      (avant.current as HTMLElement | null)?.focus?.();
    };
  }, [ouvert]);

  // Le serveur, une fois la frappe posée ; la demande d'avant est abandonnée.
  const texte = q.trim();
  useEffect(() => {
    if (!ouvert || !texte) return;
    const arret = new AbortController();
    const demander = async () => {
      try {
        const r = await fetch("/api/admin/recherche", {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ q: texte }),
          signal: arret.signal,
        });
        if (r.ok) setServeur({ q: texte, g: (await r.json()) as Groupes });
      } catch {}
    };
    const minuterie = setTimeout(() => void demander(), 150);
    return () => {
      clearTimeout(minuterie);
      arret.abort();
    };
  }, [ouvert, texte]);

  // Un clone : une valeur entière, une seule fois, après une pause plus longue (jamais à chaque frappe), pour qui voit les
  // clones seulement (sans clones.voir, ni appel refusé ni ligne au journal).
  const valeur = voitClones ? valeurClone(q) : null;
  useEffect(() => {
    if (!ouvert || !valeur || clones.has(valeur)) return;
    const arret = new AbortController();
    const demander = async () => {
      let trouve: string | null = null;
      try {
        const r = await fetch("/api/admin/clones/chercher", {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ q: valeur }),
          signal: arret.signal,
        });
        if (r.ok) trouve = ((await r.json()) as { titulaire?: string }).titulaire ?? null;
        // Refusée (404, 429, droits) : aucun groupe ; la valeur n'est pas redemandée.
      } catch {
        if (arret.signal.aborted) return;
      }
      setClones((m) => new Map(m).set(valeur, trouve));
    };
    const minuterie = setTimeout(() => void demander(), 700);
    return () => {
      clearTimeout(minuterie);
      arret.abort();
    };
  }, [ouvert, valeur, clones]);

  if (!ouvert) return null;

  const qa = sansAccents(texte);
  const g = serveur && sansAccents(serveur.q) === qa ? serveur.g : null;
  const titulaire = valeur ? clones.get(valeur) : null;
  const tous: Groupe[] = [
    { nom: TA.entreprises, res: g?.entreprises ?? [] },
    { nom: TA.clones, res: titulaire ? [{ icone: "utilisateur" as const, mono: true, nom: titulaire, sous: "", lien: adresses.clone(titulaire) }] : [] },
    { nom: TA.membres, res: g?.membres ?? [] },
    { nom: TA.journal, res: g?.journal ?? [] },
    { nom: TA.reglages, res: qa ? reglagesFixes(alertes).filter((r) => sansAccents(r.nom).includes(qa)) : [] },
  ];
  const groupes = tous
    .map((x) => ({ ...x, res: x.res.slice(0, PAR_GROUPE) }))
    .filter((x) => x.res.length);
  // « Aucun résultat. » seulement quand le serveur a répondu pour ce texte (sinon la liste attend, vide).
  const aucun = !!qa && !!g && groupes.length === 0;

  return (
    <div className="ks-voile">
      <button type="button" className="ks-fond" aria-label={TA.fermerRecherche} tabIndex={-1} onClick={onFermer} />
      <div className="ks-fen" role="dialog" aria-modal="true" aria-label={TA.chercher}>
        <div className="ks-tete">
          <label className="ks-cherche">
            <Icone nom="chercher" className="ko-ic size-[15px]" />
            <span className="sr-only">{TA.chercher}</span>
            <input
              ref={champ}
              type="search"
              autoComplete="off"
              spellCheck={false}
              value={q}
              onChange={(e) => setQ(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Escape") {
                  e.preventDefault();
                  onFermer();
                } else if (e.key === "Enter") {
                  const premier = e.currentTarget.closest(".ks-fen")?.querySelector<HTMLAnchorElement>(".ks-res");
                  if (premier) {
                    e.preventDefault();
                    premier.click();
                  }
                }
              }}
            />
          </label>
          <button type="button" className="ks-rond" aria-label={TA.fermerRecherche} onClick={onFermer}>
            <Icone nom="fermer" className="ko-ic" />
          </button>
        </div>
        {!!qa && (
          <div className="ks-liste">
            {groupes.map((x) => (
              <div key={x.nom} role="group" aria-label={x.nom} className="flex flex-col">
                <span className="ks-groupe" aria-hidden>
                  {x.nom}
                </span>
                {x.res.map((r) => (
                  <Link
                    key={r.lien + r.nom}
                    href={r.lien}
                    prefetch={false}
                    className="ks-res"
                    onClick={onFermer}
                    onKeyDown={(e) => {
                      if (e.key === "Escape") onFermer();
                    }}
                  >
                    <span className="ks-ini" aria-hidden>
                      {r.icone ? <Icone nom={r.icone} className="ko-ic size-[14px]" /> : r.ini}
                    </span>
                    <span className="ks-txt">
                      <b className={r.mono ? "ks-mono" : undefined}>{r.nom}</b>
                      {r.sous && <span>{r.sous}</span>}
                    </span>
                    <Icone nom="droite" className="ko-ic size-[14px]" />
                  </Link>
                ))}
              </div>
            ))}
            {aucun && <div className="ks-vide">{TA.aucunResultatRecherche}</div>}
          </div>
        )}
      </div>
    </div>
  );
}
