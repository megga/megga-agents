"use client";

import { useRef, useState } from "react";
import { T } from "@/lib/textes";
import { Essai, type EtatVu } from "./accueil-cartes";

// Les réglages du client (lot E4.2) : ce que l'agent d'accueil a noté, sujet par sujet, et le prénom, modifiables d'un geste
// (un texte vide efface une note) ; puis « Préparer l'agent avec ces réglages » donne la carte de l'Accueil, où l'on essaie
// l'agent et le met en service. Aux cartes de la conversation (accueil-cartes.tsx).

const SUJETS = Object.keys(T.sujets) as (keyof typeof T.sujets)[];
type Pret = { version: number; manques: string[]; aBrancher: string[]; parMegga: boolean };

async function envoyer(url: string, methode: "PUT" | "POST", corps: object): Promise<{ ok: true; lu: Record<string, unknown> } | { ok: false; erreur: string }> {
  try {
    const r = await fetch(url, { method: methode, headers: { "Content-Type": "application/json" }, body: JSON.stringify(corps) });
    const lu = await r.json().catch(() => ({}));
    return r.ok ? { ok: true, lu } : { ok: false, erreur: typeof lu.erreur === "string" ? lu.erreur : T.erreurGenerale };
  } catch {
    return { ok: false, erreur: T.serviceIndisponible };
  }
}

/** Une ligne des réglages : son titre, sa valeur, et sur un geste, le champ pour la changer. */
function Ligne({ titre, valeur, long, max, onEnregistrer }: {
  titre: string;
  valeur: string;
  long: boolean;
  /** La longueur que l'atelier garde (le ton : 200, une note : 600, le prénom : 40). */
  max: number;
  onEnregistrer: (texte: string) => Promise<string | null>;
}) {
  const [ouvert, setOuvert] = useState(false);
  const [texte, setTexte] = useState(valeur);
  const [occupe, setOccupe] = useState(false);
  const [souci, setSouci] = useState<string | null>(null);
  async function enregistrer() {
    setOccupe(true);
    const e = await onEnregistrer(texte);
    setOccupe(false);
    setSouci(e);
    if (!e) setOuvert(false);
  }
  const classeChamp = "trait w-full rounded-[14px] bg-bg px-3 py-2 text-[15px] text-ink outline-none";
  return (
    <div className="trait flex flex-col gap-1.5 rounded-[16px] bg-bg px-4 py-3">
      <div className="flex items-center gap-3">
        <span className="flex-1 text-[13px] font-semibold text-muted-ink">{titre}</span>
        {!ouvert && (
          <button type="button" onClick={() => { setTexte(valeur); setSouci(null); setOuvert(true); }}
            className="rounded-full bg-side px-3 py-1 text-[13px] font-semibold text-ink hover:bg-hover">
            {valeur ? T.modifier : T.ajouter}
          </button>
        )}
      </div>
      {ouvert ? (
        <form className="flex flex-col gap-2" onSubmit={(e) => { e.preventDefault(); void enregistrer(); }}>
          {long ? (
            <textarea value={texte} onChange={(e) => setTexte(e.target.value)} rows={3} maxLength={max} aria-label={titre} className={classeChamp} />
          ) : (
            <input value={texte} onChange={(e) => setTexte(e.target.value)} maxLength={max} aria-label={titre} className={classeChamp} />
          )}
          <div className="flex gap-2">
            <button type="submit" disabled={occupe} className="rounded-full bg-marque px-4 py-1.5 text-[14px] font-bold text-on-marque disabled:bg-eteint-fond disabled:text-eteint-texte">{T.enregistrer}</button>
            <button type="button" onClick={() => setOuvert(false)} className="rounded-full px-4 py-1.5 text-[14px] font-semibold text-ink hover:bg-hover">{T.annuler}</button>
          </div>
        </form>
      ) : (
        valeur && <span className="whitespace-pre-wrap">{valeur}</span>
      )}
      {souci && <span role="alert" className="text-[13.5px] font-semibold text-marque">{souci}</span>}
    </div>
  );
}

export function Reglages({ client, etatInitial }: { client: string; etatInitial: EtatVu }) {
  const [etat, setEtat] = useState(etatInitial);
  const [pret, setPret] = useState<Pret | null>(null);
  const [occupe, setOccupe] = useState(false);
  const [souci, setSouci] = useState<string | null>(null);
  const occupeMaintenant = useRef(false);
  const base = `/api/accueil/${encodeURIComponent(client)}`;

  async function regler(corps: { sujet: string; texte: string } | { prenom: string }): Promise<string | null> {
    const r = await envoyer(`${base}/reglages`, "PUT", corps);
    if (!r.ok) return r.erreur;
    setEtat(r.lu as unknown as EtatVu);
    setPret(null); // une version préparée avant ce changement ne le porte pas
    return null;
  }

  async function preparer() {
    if (occupeMaintenant.current) return;
    occupeMaintenant.current = true;
    setOccupe(true);
    setSouci(null);
    const r = await envoyer(`${base}/preparer`, "POST", {});
    occupeMaintenant.current = false;
    setOccupe(false);
    if (!r.ok) return setSouci(r.erreur);
    const v = r.lu as { version: number; manques?: string[]; a_brancher?: string[]; mise_en_service?: string };
    setPret({ version: v.version, manques: v.manques ?? [], aBrancher: v.a_brancher ?? [], parMegga: v.mise_en_service === "megga" });
  }

  const rien = !etat.prenom && !SUJETS.some((s) => etat.notes[s]);
  return (
    <div className="flex flex-col gap-3">
      {rien && <p className="m-0 text-[14px] text-muted-ink">{T.rienNote}</p>}
      <Ligne key={"prenom-" + (etat.prenom ?? "")} titre={T.prenom} valeur={etat.prenom ?? ""} long={false} max={40} onEnregistrer={(t) => regler({ prenom: t })} />
      {SUJETS.map((s) => (
        <Ligne key={s + "-" + (etat.notes[s] ?? "")} titre={T.sujets[s]} valeur={etat.notes[s] ?? ""} long max={s === "ton" ? 200 : 600} onEnregistrer={(t) => regler({ sujet: s, texte: t })} />
      ))}
      {pret ? (
        <Essai key={pret.version} client={client} version={pret.version} prenom={etat.prenom ?? ""} manques={pret.manques} aBrancher={pret.aBrancher}
          parMegga={pret.parMegga} active />
      ) : (
        <div className="flex flex-wrap items-center gap-3">
          <button type="button" onClick={preparer} disabled={occupe} className="rounded-full bg-marque px-5 py-2.5 text-[14.5px] font-bold text-on-marque disabled:bg-eteint-fond disabled:text-eteint-texte">
            {occupe ? T.preparationEnCours : T.preparerReglages}
          </button>
          {souci && <span role="alert" className="text-[14px] text-muted-ink">{souci}</span>}
        </div>
      )}
    </div>
  );
}
