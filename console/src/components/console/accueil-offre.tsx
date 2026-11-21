"use client";

import { useEffect, useRef, useState } from "react";
import type { OutilVu, VoixVue } from "@/lib/accueil-fil";
import { T } from "@/lib/textes";

// Les voix à écouter et les outils à brancher que l'agent d'accueil propose (lot E3). Le choix part comme un message à
// l'agent d'accueil (onDire) : c'est lui qui le note, comme le reste de la conversation.

const bouton = "flex-none rounded-full bg-side px-4 py-2 text-[14px] font-bold hover:bg-hover disabled:opacity-40";

/** Les voix : un extrait de chacune, dit avec le prénom et l'entreprise du client, puis « Choisir ». */
export function CarteVoix({ voix, client, active, onDire }: { voix: VoixVue[]; client: string; active: boolean; onDire: (t: string) => void }) {
  const [joue, setJoue] = useState<string | null>(null);
  const [souci, setSouci] = useState(false);
  const lecteur = useRef<HTMLAudioElement | null>(null);
  const adresses = useRef<Map<string, string>>(new Map()); // un extrait déjà reçu se rejoue sans le redemander

  useEffect(() => {
    const liste = adresses.current;
    return () => {
      lecteur.current?.pause();
      for (const u of liste.values()) URL.revokeObjectURL(u);
    };
  }, []);

  async function ecouter(id: string) {
    lecteur.current?.pause();
    setSouci(false);
    setJoue(id);
    let adresse = adresses.current.get(id);
    if (!adresse) {
      // Un POST, gardé comme les autres gestes (origine, droits), puis un blob : le lecteur ne redemande rien à la console.
      const r = await fetch(`/api/accueil/${encodeURIComponent(client)}/voix/${encodeURIComponent(id)}`, { method: "POST" }).catch(() => null);
      if (!r?.ok) {
        setJoue((j) => (j === id ? null : j));
        setSouci(true);
        return;
      }
      adresse = URL.createObjectURL(await r.blob());
      adresses.current.set(id, adresse);
    }
    const a = new Audio(adresse);
    lecteur.current = a;
    const fin = (erreur: boolean) => {
      if (lecteur.current !== a) return; // remplacée par une autre écoute : ni fin ni erreur à montrer
      setJoue(null);
      if (erreur) setSouci(true);
    };
    a.onended = () => fin(false);
    a.onerror = () => fin(true);
    a.play().catch((e: unknown) => fin(!(e instanceof DOMException && e.name === "AbortError")));
  }

  return (
    <div className="flex flex-col gap-2 pl-14 max-[760px]:pl-0">
      {voix.map((v) => (
        <div key={v.id} className="trait flex flex-wrap items-center gap-3 rounded-[18px] bg-bg px-4 py-3">
          <div className="flex min-w-0 flex-1 flex-col gap-0.5">
            <b>{v.nom}</b>
            {v.description && <span className="text-[14px] text-muted-ink">{v.description}</span>}
          </div>
          <button type="button" onClick={() => void ecouter(v.id)} disabled={joue === v.id} className={bouton}>
            {T.ecouter}
          </button>
          {active && (
            <button type="button" onClick={() => onDire(T.jeChoisisVoix(v.nom))} className={bouton}>
              {T.choisir}
            </button>
          )}
        </div>
      ))}
      {souci && <span className="text-[14px] text-muted-ink">{T.extraitIndisponible}</span>}
    </div>
  );
}

/**
 * Les outils : le client branche son compte sur la page du service (un lien de Composio, ouvert à côté), puis demande
 * l'outil. L'état « branché » se relit quand il revient sur la console.
 */
export function CarteOutils({ outils, client, active, onDire }: { outils: OutilVu[]; client: string; active: boolean; onDire: (t: string) => void }) {
  const [branches, setBranches] = useState<Record<string, boolean>>(() => Object.fromEntries(outils.map((o) => [o.id, o.branche])));
  const [occupe, setOccupe] = useState<string | null>(null);
  const [souci, setSouci] = useState<string | null>(null);

  useEffect(() => {
    if (!active) return;
    async function relire() {
      const r = await fetch(`/api/accueil/${encodeURIComponent(client)}/outils`).catch(() => null);
      const lu = r?.ok ? await r.json().catch(() => null) : null;
      if (lu && Array.isArray(lu.outils)) {
        setBranches((b) => ({ ...b, ...Object.fromEntries(lu.outils.map((o: { id: string; branche: boolean }) => [o.id, o.branche === true])) }));
      }
    }
    // À l'ouverture (un retour de la page du service recharge la console) et quand l'onglet revient au premier plan.
    void relire();
    const surRetour = () => void relire();
    addEventListener("focus", surRetour);
    return () => removeEventListener("focus", surRetour);
  }, [active, client]);

  async function brancher(id: string) {
    if (occupe) return;
    setOccupe(id);
    setSouci(null);
    // La fenêtre s'ouvre dans le geste du clic (sinon le navigateur la bloque), puis reçoit l'adresse du lien.
    const fenetre = window.open("", "_blank");
    if (fenetre) fenetre.opener = null; // la page du service ne peut pas toucher à la console
    try {
      const r = await fetch(`/api/accueil/${encodeURIComponent(client)}/outils/${encodeURIComponent(id)}`, { method: "POST" });
      const lu = await r.json().catch(() => ({}));
      if (!r.ok || typeof lu.lien !== "string" || !lu.lien.startsWith("https://")) {
        fenetre?.close();
        setSouci(typeof lu.erreur === "string" ? lu.erreur : T.serviceIndisponible);
        return;
      }
      if (fenetre) fenetre.location.assign(lu.lien);
      else window.location.assign(lu.lien);
    } catch {
      fenetre?.close();
      setSouci(T.serviceIndisponible);
    } finally {
      setOccupe(null);
    }
  }

  return (
    <div className="flex flex-col gap-2 pl-14 max-[760px]:pl-0">
      {outils.map((o) => (
        <div key={o.id} className="trait flex flex-wrap items-center gap-3 rounded-[18px] bg-bg px-4 py-3">
          <div className="flex min-w-0 flex-1 flex-col gap-0.5">
            <b>{o.titre}</b>
            <span className="text-[14px] text-muted-ink">{o.description}</span>
          </div>
          {branches[o.id] ? (
            <span className="flex-none text-[14px] font-bold text-muted-ink">{T.branche}</span>
          ) : (
            active && (
              <button type="button" onClick={() => void brancher(o.id)} disabled={occupe !== null} className={bouton}>
                {T.brancher}
              </button>
            )
          )}
          {active && (
            <button type="button" onClick={() => onDire(T.jeVeuxOutil(o.titre))} className={bouton}>
              {T.ajouter}
            </button>
          )}
        </div>
      ))}
      {souci && <span className="text-[14px] text-muted-ink">{souci}</span>}
    </div>
  );
}
