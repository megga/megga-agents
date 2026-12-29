"use client";

import { useEffect, useRef, useState } from "react";
import type { OutilVu, VoixVue } from "@/lib/accueil-fil";
import { T } from "@/lib/textes";
import { BOUTON_LIGNE as bouton } from "./ligne";

// Les voix à écouter et les outils à brancher que l'agent d'accueil propose (lot E3). Le choix part comme un message à
// l'agent d'accueil (onDire) : c'est lui qui le note, comme le reste de la conversation.

// Un son muet, joué dans le clic : Safari (iPhone) n'autorise ensuite ce lecteur à jouer l'extrait reçu plus tard.
const MUET = "data:audio/wav;base64,UklGRiUAAABXQVZFZm10IBAAAAABAAEAQB8AAEAfAAABAAgAZGF0YQEAAACA";

/** Les voix : un extrait de chacune, dit avec le prénom et l'entreprise du client, puis « Choisir ». */
export function CarteVoix({ voix, client, prenom, active, onDire }: {
  voix: VoixVue[];
  client: string;
  prenom: string;
  active: boolean;
  onDire: (t: string) => void;
}) {
  const [joue, setJoue] = useState<string | null>(null);
  const [souci, setSouci] = useState(false);
  const lecteur = useRef<HTMLAudioElement | null>(null);
  // Un extrait déjà reçu se rejoue sans le redemander, pour cette voix et ce prénom (un prénom changé se redit).
  const adresses = useRef<Map<string, string>>(new Map());
  const demande = useRef(0); // la dernière écoute demandée : une plus ancienne qui finit après elle ne fait plus rien

  useEffect(() => {
    const liste = adresses.current;
    return () => {
      demande.current += 1;
      lecteur.current?.pause();
      lecteur.current = null;
      for (const u of liste.values()) URL.revokeObjectURL(u);
      liste.clear(); // la page peut revenir (Activity) : jamais une adresse révoquée rejouée
    };
  }, []);

  async function ecouter(id: string) {
    const n = ++demande.current;
    lecteur.current?.pause();
    // Créé et lancé dans le clic, sur un son muet : Safari laisse ensuite ce lecteur jouer l'extrait arrivé plus tard.
    const a = new Audio(MUET);
    lecteur.current = a;
    a.play().catch(() => {});
    setSouci(false);
    setJoue(id);
    const fin = (erreur: boolean) => {
      if (n !== demande.current) return; // remplacée par une autre écoute : ni fin ni erreur à montrer
      setJoue(null);
      if (erreur) setSouci(true);
    };
    const cle = `${id}|${prenom}`;
    let adresse = adresses.current.get(cle);
    if (!adresse) {
      try {
        // Un POST, gardé comme les autres gestes (origine, droits), puis un blob : le lecteur ne redemande rien.
        const r = await fetch(`/api/accueil/${encodeURIComponent(client)}/voix/${encodeURIComponent(id)}`, { method: "POST" });
        if (!r.ok) throw new Error("extrait refusé");
        const son = await r.blob();
        if (n !== demande.current) return;
        adresse = URL.createObjectURL(son);
        adresses.current.set(cle, adresse);
      } catch {
        fin(true);
        return;
      }
    }
    if (n !== demande.current) return;
    a.onended = () => fin(false);
    a.onerror = () => fin(true);
    a.src = adresse;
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

/** Ce qui est connecté, relu ; null : pas de réponse. */
async function lireBranches(client: string): Promise<Record<string, boolean> | null> {
  const r = await fetch(`/api/accueil/${encodeURIComponent(client)}/outils`).catch(() => null);
  const lu = r?.ok ? await r.json().catch(() => null) : null;
  return lu && Array.isArray(lu.outils) ? Object.fromEntries(lu.outils.map((o: { id: string; branche: boolean }) => [o.id, o.branche === true])) : null;
}

/**
 * Brancher un compte sur la page du service (un lien du catalogue de connexions, ouvert à côté) : l'état de chaque outil, relu
 * quand le client revient sur la console, et le geste. ecran : l'écran Applications, qui vient de lire cet état lui-même (rien à
 * relire à l'ouverture) et où le service ramène le client ; sinon, l'accueil.
 */
export function useBranchements({ outils, client, active, ecran }: { outils: Pick<OutilVu, "id" | "branche">[]; client: string; active: boolean; ecran?: "applications" }) {
  const [branches, setBranches] = useState<Record<string, boolean>>(() => Object.fromEntries(outils.map((o) => [o.id, o.branche])));
  const [occupe, setOccupe] = useState<string | null>(null);
  const [souci, setSouci] = useState<string | null>(null);

  useEffect(() => {
    if (!active) return;
    // À l'ouverture (un retour de la page du service recharge la console) et quand l'onglet revient au premier plan.
    async function relire() {
      const lus = await lireBranches(client);
      if (lus) setBranches((b) => ({ ...b, ...lus }));
    }
    if (!ecran) void relire();
    const surRetour = () => void relire();
    addEventListener("focus", surRetour);
    return () => removeEventListener("focus", surRetour);
  }, [active, client, ecran]);

  async function brancher(id: string) {
    if (occupe) return;
    setOccupe(id);
    setSouci(null);
    // La fenêtre s'ouvre dans le geste du clic (sinon le navigateur la bloque), puis reçoit l'adresse du lien.
    const fenetre = window.open("", "_blank");
    if (fenetre) fenetre.opener = null; // la page du service ne peut pas toucher à la console
    try {
      const r = await fetch(`/api/accueil/${encodeURIComponent(client)}/outils/${encodeURIComponent(id)}`, {
        method: "POST",
        ...(ecran ? { headers: { "Content-Type": "application/json" }, body: JSON.stringify({ ecran }) } : {}),
      });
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

  /** Débrancher le compte ; un refus lève sa phrase, pour la fenêtre de confirmation. */
  async function debrancher(id: string) {
    setSouci(null);
    const r = await fetch(`/api/accueil/${encodeURIComponent(client)}/outils/${encodeURIComponent(id)}`, { method: "DELETE" }).catch(() => null);
    // Relu dans tous les cas : la réponse a pu se perdre, et une autre application du même service a pu partir avec elle.
    const lus = await lireBranches(client);
    setBranches((b) => ({ ...b, ...(r?.ok ? { [id]: false } : {}), ...lus }));
    if (r?.ok) return;
    const lu = await r?.json().catch(() => null);
    throw new Error(typeof lu?.erreur === "string" ? lu.erreur : T.serviceIndisponible);
  }

  return { branches, occupe, souci, brancher, debrancher };
}

/** Les outils proposés dans la conversation : le client branche son compte, puis demande l'outil à l'agent d'accueil. */
export function CarteOutils({ outils, client, active, onDire }: { outils: OutilVu[]; client: string; active: boolean; onDire: (t: string) => void }) {
  const { branches, occupe, souci, brancher } = useBranchements({ outils, client, active });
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
