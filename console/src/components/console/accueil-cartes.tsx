"use client";

import { useRef, useState } from "react";
import type { Carte } from "@/lib/accueil-fil";
import { T } from "@/lib/textes";
import { CarteOutils, CarteVoix } from "./accueil-offre";
import { Fleche } from "./icones";

// Les cartes que l'agent d'accueil fait apparaître dans le fil (lots E2 et E3) et ce qu'il a noté, sur le côté.

export type EtatVu = { notes: Record<string, string>; modele: string | null; prenom: string | null; version: number | null };

const SUJETS = Object.keys(T.sujets) as (keyof typeof T.sujets)[];

/** Ce que l'agent d'accueil a noté, sujet par sujet ; rien tant qu'il n'a rien noté. */
export function Notes({ etat }: { etat: EtatVu | null }) {
  const notes = SUJETS.filter((s) => etat?.notes[s]);
  if (!etat || (!notes.length && !etat.prenom)) return null;
  return (
    <aside className="flex flex-col gap-3" aria-label={T.noteTitre}>
      <h2 className="m-0 text-[15px] font-extrabold">{T.noteTitre}</h2>
      {notes.map((s) => (
        <div key={s} className="flex flex-col gap-0.5 rounded-[16px] bg-bg px-4 py-3">
          <span className="text-[13px] font-semibold text-muted-ink">{T.sujets[s]}</span>
          <span className="whitespace-pre-wrap">{etat.notes[s]}</span>
        </div>
      ))}
      {etat.prenom && (
        <div className="flex flex-col gap-0.5 rounded-[16px] bg-bg px-4 py-3">
          <span className="text-[13px] font-semibold text-muted-ink">{T.prenom}</span>
          <span>{etat.prenom}</span>
        </div>
      )}
    </aside>
  );
}

/** Une carte du fil. onDire : envoyer un message à l'agent d'accueil (le choix d'un modèle). */
export function CarteAccueil({ carte, client, prenom, active, onDire }: {
  carte: Carte;
  client: string;
  prenom: string;
  active: boolean;
  onDire: (texte: string) => void;
}) {
  if (carte.genre === "modeles") {
    return (
      <div className="flex flex-col gap-2 pl-14 max-[760px]:pl-0">
        {carte.modeles.map((m) => (
          <div key={m.id} className="trait flex items-start gap-3 rounded-[18px] bg-bg px-4 py-3">
            <div className="flex min-w-0 flex-1 flex-col gap-0.5">
              <b>{m.titre}</b>
              <span className="text-[14px] text-muted-ink">{m.description}</span>
            </div>
            {active && (
              <button type="button" onClick={() => onDire(T.jeChoisis(m.titre))} className="flex-none rounded-full bg-side px-4 py-2 text-[14px] font-bold hover:bg-hover">
                {T.choisir}
              </button>
            )}
          </div>
        ))}
      </div>
    );
  }
  if (carte.genre === "voix") return <CarteVoix voix={carte.voix} client={client} prenom={prenom} active={active} onDire={onDire} />;
  if (carte.genre === "outils") return <CarteOutils outils={carte.outils} client={client} active={active} onDire={onDire} />;
  if (carte.genre !== "pret") {
    const texte = carte.genre === "choisi" ? T.modeleChoisi(carte.titre)
      : carte.genre === "prenom" ? T.prenomNote(carte.prenom)
        : carte.genre === "voixChoisie" ? T.voixChoisie(carte.nom)
          : T.outilAjoute(carte.titre);
    return <div className="pl-14 text-[14px] font-semibold text-muted-ink max-[760px]:pl-0">{texte}</div>;
  }
  return (
    <Essai client={client} version={carte.version} prenom={prenom} manques={carte.manques} aBrancher={carte.aBrancher}
      parMegga={carte.parMegga} active={active} />
  );
}

type Echange = { id: string; role: "user" | "assistant"; texte: string };

/** L'agent préparé : on lui écrit comme un client (l'essai de l'atelier), puis on le met en service. */
export function Essai({ client, version, prenom, manques, aBrancher, parMegga, active }: {
  client: string;
  version: number;
  prenom: string;
  manques: string[];
  aBrancher: string[];
  parMegga: boolean;
  active: boolean;
}) {
  const [echanges, setEchanges] = useState<Echange[]>([]);
  const [texte, setTexte] = useState("");
  const [occupe, setOccupe] = useState(false);
  const [souci, setSouci] = useState<string | null>(null);
  const [enService, setEnService] = useState(false);
  const [conversation] = useState(() => "accueil-" + crypto.randomUUID().slice(0, 8));
  const occupeMaintenant = useRef(false); // deux clics avant le rendu suivant : un seul envoi
  const pret = manques.length === 0; // sinon l'atelier refuse l'essai : MEGGA doit d'abord finir son réglage

  async function poster(chemin: string, corps: object): Promise<Record<string, unknown> | null> {
    if (occupeMaintenant.current) return null;
    occupeMaintenant.current = true;
    setOccupe(true);
    setSouci(null);
    try {
      const r = await fetch(`/api/accueil/${encodeURIComponent(client)}/${chemin}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(corps),
      });
      const lu = await r.json().catch(() => ({}));
      if (!r.ok) {
        setSouci(typeof lu.erreur === "string" ? lu.erreur : T.erreurGenerale);
        return null;
      }
      return lu;
    } catch {
      setSouci(T.serviceIndisponible);
      return null;
    } finally {
      occupeMaintenant.current = false;
      setOccupe(false);
    }
  }

  async function ecrire() {
    const t = texte.trim();
    if (!t || occupe) return;
    setTexte("");
    setEchanges((e) => [...e, { id: crypto.randomUUID(), role: "user", texte: t }]);
    const r = await poster("essai", { version, message: t, conversation });
    if (r && typeof r.reponse === "string") setEchanges((e) => [...e, { id: crypto.randomUUID(), role: "assistant", texte: r.reponse as string }]);
  }

  async function activer() {
    if (await poster("activer", { version })) setEnService(true);
  }

  const essaye = echanges.some((e) => e.role === "assistant");
  return (
    <div className="trait flex flex-col gap-3 rounded-[22px] bg-bg p-4 max-[760px]:p-3">
      <b>{T.agentPret(prenom)}</b>
      {manques.length > 0 && <span className="text-[14px] text-muted-ink">{T.manqueMegga}</span>}
      {aBrancher.length > 0 && <span className="text-[14px] text-muted-ink">{T.resteABrancher}</span>}
      {parMegga && <span className="text-[14px] text-muted-ink">{T.miseEnServiceMegga}</span>}
      {echanges.map((e) => (
        <div
          key={e.id}
          className={
            "max-w-[85%] rounded-[18px] px-4 py-2.5 whitespace-pre-wrap " +
            (e.role === "user" ? "self-end rounded-br-[6px] bg-hover" : "self-start rounded-bl-[6px] bg-side")
          }
        >
          {e.texte}
        </div>
      ))}
      {active && pret && !enService && (
        <form
          className="trait flex items-end gap-1.5 rounded-[24px] bg-bg py-[5px] pr-[5px] pl-4"
          onSubmit={(e) => {
            e.preventDefault();
            void ecrire();
          }}
        >
          <input
            value={texte}
            onChange={(e) => setTexte(e.target.value)}
            placeholder={T.ecrireCommeClient(prenom)}
            aria-label={T.ecrireCommeClient(prenom)}
            maxLength={4000}
            className="min-w-0 flex-1 self-center border-0 bg-transparent py-2 text-[16px] outline-none placeholder:text-faint"
          />
          <button type="submit" aria-label={T.envoyer} disabled={!texte.trim() || occupe} className="grid size-9 flex-none place-items-center rounded-full bg-marque text-on-marque disabled:bg-eteint-fond disabled:text-eteint-texte">
            <Fleche className="size-4" />
          </button>
        </form>
      )}
      {souci && <span className="text-[14px] text-muted-ink">{souci}</span>}
      {enService ? (
        <b>{T.enService(prenom)}</b>
      ) : (
        active && pret && !parMegga && (
          <div className="flex flex-wrap items-center gap-3">
            <button type="button" onClick={activer} disabled={!essaye || occupe} className="rounded-full bg-marque px-5 py-2.5 text-[14.5px] font-bold text-on-marque disabled:bg-eteint-fond disabled:text-eteint-texte">
              {occupe && essaye ? T.miseEnServiceEnCours : T.mettreEnService}
            </button>
            {!essaye && <span className="text-[14px] text-muted-ink">{T.essayerDabord}</span>}
          </div>
        )
      )}
    </div>
  );
}
