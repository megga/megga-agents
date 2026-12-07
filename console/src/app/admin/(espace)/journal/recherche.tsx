"use client";

import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { Icone } from "@/components/admin/icones";
import { BOUTON, BOUTON2 } from "@/components/admin/pieces";
import { TA } from "@/lib/admin/textes";
import { adresseJournal, nombreDeFiltres, PERIODES, type ParamsJournal, type Periode, type Resultat } from "./adresse";

// Le haut de la liste du journal (toile Console MEGGA, Journal.dc.html, .kj-haut) : la recherche, puis le bouton Filtres et son
// panneau (Résultat, Période, Client ; dans le Moteur, Résultat compte aussi Expiré et Client devient Entreprise). Le texte cherché part dans l'adresse (?q=) un instant après la frappe ; les filtres, à
// Appliquer. L'un comme l'autre ramènent à la première page et ferment le geste ouvert ; le reste de l'adresse demeure. Rien ne
// part tant que le texte est celui de l'adresse : au retour sur une page que la console gardait cachée (ses effets se
// rejouent), le geste ouvert et la page restent. Une adresse changée d'ailleurs (le rail, un lien) se reprend.

export type ClientFiltre = { cle: string; nom: string; mono: boolean };

const NOMS_PERIODES: Record<Periode, string> = { 1: TA.aujourdhui, 7: TA.periode7j, 30: TA.periode30j };

export function OutilsJournal({ p, clients, moteur = false }: { p: ParamsJournal; clients: ClientFiltre[]; moteur?: boolean }) {
  const router = useRouter();
  const [texte, setTexte] = useState(p.q);
  const [qVu, setQVu] = useState(p.q);
  const [envoye, setEnvoye] = useState(p.q);
  if (p.q !== qVu) {
    setQVu(p.q);
    if (p.q !== envoye) setTexte(p.q);
  }
  useEffect(() => {
    const voulu = texte.trim();
    if (voulu === p.q) return;
    const t = setTimeout(() => {
      setEnvoye(voulu);
      router.replace(adresseJournal({ ...p, q: voulu, p: 1, g: null }), { scroll: false });
    }, 300);
    return () => clearTimeout(t);
  }, [texte, p, router]);
  return (
    <div className="kj-haut">
      <label className="ko-cherche">
        <Icone nom="chercher" className="size-[15px]" />
        <span className="sr-only">{TA.chercherGeste}</span>
        <input type="search" autoComplete="off" spellCheck={false} placeholder={TA.chercherGeste} value={texte} onChange={(e) => setTexte(e.target.value)} />
      </label>
      <FiltresJournal p={p} clients={clients} moteur={moteur} onAppliquer={(f) => router.push(adresseJournal({ ...p, ...f, p: 1, g: null }), { scroll: false })} />
    </div>
  );
}

type Choix = Pick<ParamsJournal, "res" | "per" | "cli">;

function FiltresJournal({ p, clients, moteur, onAppliquer }: { p: ParamsJournal; clients: ClientFiltre[]; moteur: boolean; onAppliquer: (c: Choix) => void }) {
  const [ouvert, setOuvert] = useState(false);
  const [brouillon, setBrouillon] = useState<Choix>({ res: p.res, per: p.per, cli: p.cli });
  const [cherche, setCherche] = useState("");
  const n = nombreDeFiltres(p);
  useEffect(() => {
    if (!ouvert) return;
    const echap = (e: KeyboardEvent) => e.key === "Escape" && setOuvert(false);
    document.addEventListener("keydown", echap);
    return () => document.removeEventListener("keydown", echap);
  }, [ouvert]);
  const resultats: { cle: Resultat; nom: string }[] = [
    { cle: "ok", nom: TA.reussi },
    { cle: "refuse", nom: TA.refuseCourt },
    ...(moteur ? [{ cle: "expire" as const, nom: TA.expireCourt }] : []),
  ];
  const motif = cherche.trim().toLocaleLowerCase("fr");
  const vus = motif ? clients.filter((c) => c.nom.toLocaleLowerCase("fr").includes(motif)) : clients;
  const basculer = <T,>(l: T[], x: T) => (l.includes(x) ? l.filter((v) => v !== x) : [...l, x]);
  return (
    <div className="ko-plus">
      <button
        type="button"
        className={BOUTON2}
        aria-expanded={ouvert}
        onClick={() => {
          setBrouillon({ res: p.res, per: p.per, cli: p.cli });
          setCherche("");
          setOuvert((o) => !o);
        }}
      >
        <Icone nom="filtre" className="size-[15px]" />
        {TA.filtres}
        {n > 0 && <span className="kf-n">{n}</span>}
      </button>
      {ouvert && (
        <>
          <button type="button" className="ko-fond" aria-label={TA.fermerFiltres} tabIndex={-1} onClick={() => setOuvert(false)} />
          <div className="kf-pan" role="dialog" aria-label={TA.filtres}>
            <div className="kf-grp" role="group" aria-label={TA.resultat}>
              <span className="ko-et">{TA.resultat}</span>
              <div className="ko-pils">
                {resultats.map((r) => (
                  <button key={r.cle} type="button" className="ko-pil" aria-pressed={brouillon.res.includes(r.cle)} onClick={() => setBrouillon((b) => ({ ...b, res: basculer(b.res, r.cle) }))}>
                    {r.nom}
                  </button>
                ))}
              </div>
            </div>
            <div className="kf-grp" role="group" aria-label={TA.periode}>
              <span className="ko-et">{TA.periode}</span>
              <div className="ko-pils">
                {PERIODES.map((j) => (
                  <button key={j} type="button" className="ko-pil" aria-pressed={brouillon.per === j} onClick={() => setBrouillon((b) => ({ ...b, per: b.per === j ? null : j }))}>
                    {NOMS_PERIODES[j]}
                  </button>
                ))}
              </div>
            </div>
            {clients.length > 0 && (
              <div className="kf-grp">
                <span className="ko-et" id="kj-clients">{moteur ? TA.entreprise : TA.client}</span>
                <div className="kj-pays">
                  <input
                    className="kj-pays-cherche"
                    type="text"
                    aria-label={TA.rechercher}
                    placeholder={TA.rechercher}
                    autoComplete="off"
                    spellCheck={false}
                    value={cherche}
                    onChange={(e) => setCherche(e.target.value)}
                  />
                  <div className="kj-pays-options" role="listbox" aria-multiselectable="true" aria-labelledby="kj-clients">
                    {vus.map((c) => {
                      const on = brouillon.cli.includes(c.cle);
                      return (
                        <button key={c.cle} type="button" role="option" aria-selected={on} onClick={() => setBrouillon((b) => ({ ...b, cli: basculer(b.cli, c.cle) }))}>
                          <span className={c.mono ? "kjq-mono" : undefined}>{c.nom}</span>
                          {on && <Icone nom="ok" className="kj-coche size-[14px]" />}
                        </button>
                      );
                    })}
                    {vus.length === 0 && <p className="kj-pays-vide">{moteur ? TA.aucuneEntreprise : TA.aucunClient}</p>}
                  </div>
                </div>
              </div>
            )}
            <div className="ko-fin">
              <button type="button" className="ko-lien ko-gauche" onClick={() => setBrouillon({ res: [], per: null, cli: [] })}>
                {TA.effacer}
              </button>
              <button
                type="button"
                className={BOUTON}
                onClick={() => {
                  onAppliquer(brouillon);
                  setOuvert(false);
                }}
              >
                {TA.appliquer}
              </button>
            </div>
          </div>
        </>
      )}
    </div>
  );
}
