"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { appeler } from "./garde";
import {
  barres,
  ecoute,
  type EtatDictee,
  etatInitial,
  type Evenement,
  lireJeton,
  lireMessage,
  morceau,
  niveau,
  Reechantillonneur,
  relancer,
  SEUIL_VOIX,
  transition,
  VOIX_RECENTE_MS,
} from "./dictee";

// Le micro, l'égaliseur et la socket de la dictée (lot O4), menés par la machine d'état de dictee.ts. Une écoute : le micro
// (getUserMedia), un contexte audio où un AudioWorklet rend le son brut et un AnalyserNode son spectre (les quatre barres),
// puis des tranches d'une minute : un jeton par tranche (la route de la console), une socket par jeton. La personne parle
// encore à la fin d'une tranche : une autre s'ouvre, le micro reste ouvert et le son d'entre-temps attend dans la file.
// Tout s'arrête au clic, à la limite, à un refus, et quand l'écran s'en va (démontage) : micro coupé, socket fermée, contexte
// audio libéré.

/** Le module du son brut : des morceaux de 2 048 échantillons, rendus tels quels au fil principal. */
const MODULE_SON = `class Son extends AudioWorkletProcessor{constructor(){super();this.b=new Float32Array(2048);this.n=0}process(e){const c=e[0]&&e[0][0];if(c)for(let i=0;i<c.length;i++){this.b[this.n++]=c[i];if(this.n===2048){this.port.postMessage(this.b,[this.b.buffer]);this.b=new Float32Array(2048);this.n=0}}return true}}registerProcessor("megga-dictee",Son)`;
let adresseModule: string | null = null;
const moduleSon = () => (adresseModule ??= URL.createObjectURL(new Blob([MODULE_SON], { type: "text/javascript" })));

/** La file du son tant que la socket n'est pas ouverte : 5 s au plus (50 morceaux de 100 ms), les plus anciens partent d'abord. */
const FILE_MAX = 50;
/** Avant la fin d'une tranche, la phrase en cours est close (commit) : le service la rend finie avant de fermer. */
const COMMIT_AVANT_MS = 2_000;
/** Après l'arrêt au bouton, la dernière phrase finie est attendue 1,5 s au plus. */
const ATTENTE_FINALE_MS = 1_500;
/** La hauteur fixe des quatre barres, la pré-production (--h), quand le mouvement est réduit et avant la première mesure. */
export const HAUTEURS = [0.5, 1, 0.7, 0.35] as const;

type Ecoute = {
  session: number;
  fini: boolean;
  flux?: MediaStream;
  contexte?: AudioContext;
  noeud?: AudioWorkletNode;
  analyseur?: AnalyserNode;
  ws?: WebSocket | null;
  ouverte: boolean;
  panne: boolean;
  file: string[];
  son?: Reechantillonneur;
  tranches: number;
  derniereVoix: number;
  minuterie?: ReturnType<typeof setTimeout>;
  image?: number;
  abandon?: AbortController;
};

export function useDictee({ utilisateur, texte, ecrire }: { utilisateur: string; texte: string; ecrire: (v: string) => void }) {
  const [etat, setEtat] = useState<EtatDictee>(() => etatInitial(texte));
  const courant = useRef(etat);
  const ici = useRef<Ecoute | null>(null);
  /** Les sockets qui rendent encore la dernière phrase après l'arrêt au bouton. */
  const finales = useRef(new Map<WebSocket, ReturnType<typeof setTimeout>>());
  const monte = useRef(true);
  const barresDom = useRef<(HTMLElement | null)[]>([]);
  const ecrireRef = useRef(ecrire);
  useEffect(() => {
    ecrireRef.current = ecrire;
  });

  // Les fonctions se citent l'une l'autre (une transition démarre ou arrête une écoute) : une référence, posée à chaque rendu.
  const moteur = useRef<{ faire: (ev: Evenement) => void }>({ faire: () => {} });

  const actif = (e: Ecoute) => ici.current === e && !e.fini && monte.current;

  /** Tout ce qu'une écoute tient : le micro, le contexte audio, la boucle de l'égaliseur, la demande en cours, la minuterie. */
  function liberer(e: Ecoute) {
    e.fini = true;
    if (e.image !== undefined) cancelAnimationFrame(e.image);
    if (e.minuterie) clearTimeout(e.minuterie);
    e.abandon?.abort();
    e.flux?.getTracks().forEach((t) => t.stop());
    if (e.noeud) e.noeud.port.onmessage = null;
    e.noeud?.disconnect();
    e.analyseur?.disconnect();
    if (e.contexte && e.contexte.state !== "closed") void e.contexte.close().catch(() => {});
    for (const b of barresDom.current) b?.style.removeProperty("transform");
    if (ici.current === e) ici.current = null;
  }

  function envoyer(e: Ecoute, message: string) {
    if (e.ws && e.ouverte && e.ws.readyState === WebSocket.OPEN) return e.ws.send(message);
    e.file.push(message);
    if (e.file.length > FILE_MAX) e.file.shift();
  }

  /** L'arrêt d'une écoute. `finale` (le bouton) : la phrase en cours est close, sa version finie attendue un instant. */
  function arreter(e: Ecoute, finale: boolean) {
    const ws = e.ws;
    const reste = e.son?.vider();
    liberer(e);
    if (!ws) return;
    e.ws = null;
    if (!finale || !e.ouverte || ws.readyState !== WebSocket.OPEN) return ws.close();
    if (reste) ws.send(morceau(reste));
    ws.send(morceau(null, true));
    const fermer = () => {
      clearTimeout(attente);
      finales.current.delete(ws);
      ws.onmessage = ws.onclose = null;
      ws.close();
      moteur.current.faire({ type: "fin-attente", session: e.session });
    };
    const attente = setTimeout(fermer, ATTENTE_FINALE_MS);
    finales.current.set(ws, attente);
    ws.onmessage = (m) => {
      const x = lireMessage(m.data);
      if (x.type !== "valide") return;
      moteur.current.faire({ type: "valide", session: e.session, texte: x.texte });
      fermer();
    };
    ws.onclose = fermer;
  }

  /** Une tranche : un jeton, puis une socket ; à sa fermeture, une autre si la personne parle encore. */
  async function trancher(e: Ecoute) {
    const { faire } = moteur.current;
    // L'écoute finie entre-temps (le champ plein, l'arrêt) : aucun jeton de plus.
    if (!actif(e)) return;
    e.abandon = new AbortController();
    const r = await appeler(utilisateur, "/api/clone/premiers-pas/dictee", { method: "POST", signal: e.abandon.signal });
    const corps = r ? await r.json().catch(() => null) : null;
    if (!actif(e)) return;
    const jeton = r ? lireJeton(r.status, corps) : { refus: "indisponible" as const };
    if ("refus" in jeton) return faire({ type: "refus", session: e.session, refus: jeton.refus });
    e.tranches++;
    e.ouverte = false;
    let ws: WebSocket;
    try {
      ws = new WebSocket(jeton.adresse);
    } catch {
      return faire({ type: "refus", session: e.session, refus: "indisponible" });
    }
    e.ws = ws;
    ws.onopen = () => {
      if (e.ws !== ws || !actif(e)) return;
      e.ouverte = true;
      for (const m of e.file.splice(0)) ws.send(m);
      // La phrase en cours close un peu avant la fin de la tranche : elle n'est pas coupée par la fermeture.
      e.minuterie = setTimeout(() => e.ws === ws && envoyer(e, morceau(null, true)), Math.max(0, jeton.secondes * 1000 - COMMIT_AVANT_MS));
    };
    ws.onmessage = (m) => {
      if (e.ws !== ws || !actif(e)) return;
      const x = lireMessage(m.data);
      if (x.type === "partiel" || x.type === "valide") {
        // Une phrase en cours : la personne parle (une phrase finie, non : elle peut s'être tue).
        if (x.type === "partiel" && x.texte.trim()) e.derniereVoix = performance.now();
        faire({ type: x.type, session: e.session, texte: x.texte });
      } else if (x.type === "panne") e.panne = true;
    };
    ws.onclose = () => {
      if (e.ws !== ws) return;
      e.ws = null;
      if (e.minuterie) clearTimeout(e.minuterie);
      if (!actif(e)) return;
      // Fermée avant d'avoir servi, ou sur un refus du service : la dictée est indisponible, le texte reste.
      if (!e.ouverte || e.panne) return faire({ type: "refus", session: e.session, refus: "indisponible" });
      e.ouverte = false;
      const voixRecente = performance.now() - e.derniereVoix < VOIX_RECENTE_MS;
      if (relancer({ phase: courant.current.phase, voixRecente, tranches: e.tranches })) {
        faire({ type: "tranche", session: e.session });
        if (ecoute(courant.current.phase)) void trancher(e);
      } else faire({ type: "arret", session: e.session });
    };
  }

  /** Une écoute : le micro d'abord (sans lui, aucun jeton n'est demandé), le son et l'égaliseur, puis la première tranche. */
  async function demarrer(session: number) {
    const { faire } = moteur.current;
    const e: Ecoute = { session, fini: false, ouverte: false, panne: false, file: [], tranches: 0, derniereVoix: -Infinity };
    if (ici.current) liberer(ici.current);
    ici.current = e;
    if (!navigator.mediaDevices?.getUserMedia) return faire({ type: "micro-refuse", session });
    let flux: MediaStream;
    try {
      flux = await navigator.mediaDevices.getUserMedia({ audio: { channelCount: 1, echoCancellation: true, noiseSuppression: true, autoGainControl: true } });
    } catch (x) {
      if (!actif(e)) return;
      // Refusé, ou aucun micro : l'icône barrée ; une autre panne : la dictée indisponible.
      const nom = x instanceof DOMException ? x.name : "";
      return faire(
        ["NotAllowedError", "SecurityError", "NotFoundError", "OverconstrainedError"].includes(nom) || !nom
          ? { type: "micro-refuse", session }
          : { type: "refus", session, refus: "indisponible" },
      );
    }
    e.flux = flux;
    if (!actif(e)) return liberer(e);
    try {
      if (typeof AudioWorkletNode === "undefined") throw new Error("sans AudioWorklet");
      const contexte = new AudioContext();
      e.contexte = contexte;
      await contexte.audioWorklet.addModule(moduleSon());
      if (!actif(e)) return liberer(e);
      const source = contexte.createMediaStreamSource(flux);
      const analyseur = contexte.createAnalyser();
      analyseur.fftSize = 512;
      analyseur.smoothingTimeConstant = 0.6;
      const noeud = new AudioWorkletNode(contexte, "megga-dictee", { numberOfInputs: 1, numberOfOutputs: 1, outputChannelCount: [1] });
      source.connect(analyseur);
      source.connect(noeud);
      // Une sortie muette (le module n'y écrit rien) : le nœud reste dans le graphe et reçoit le son.
      noeud.connect(contexte.destination);
      e.analyseur = analyseur;
      e.noeud = noeud;
      e.son = new Reechantillonneur(contexte.sampleRate);
      noeud.port.onmessage = (m: MessageEvent<Float32Array>) => {
        if (!actif(e)) return;
        if (niveau(m.data) > SEUIL_VOIX) e.derniereVoix = performance.now();
        for (const pcm of e.son!.pousser(m.data)) envoyer(e, morceau(pcm));
      };
      void contexte.resume().catch(() => {});
      // L'égaliseur suit la voix ; le mouvement réduit, les barres restent fixes.
      if (!matchMedia("(prefers-reduced-motion: reduce)").matches) {
        const spectre = new Uint8Array(analyseur.frequencyBinCount);
        const boucle = () => {
          if (!actif(e)) return;
          analyseur.getByteFrequencyData(spectre);
          const h = barres(spectre, contexte.sampleRate, analyseur.fftSize);
          barresDom.current.forEach((b, i) => b && (b.style.transform = `scaleY(${h[i].toFixed(3)})`));
          e.image = requestAnimationFrame(boucle);
        };
        e.image = requestAnimationFrame(boucle);
      }
    } catch {
      if (!actif(e)) return;
      return faire({ type: "refus", session, refus: "indisponible" });
    }
    await trancher(e);
  }

  moteur.current.faire = (ev: Evenement) => {
    if (!monte.current) return;
    const avant = courant.current;
    const apres = transition(avant, ev);
    if (apres === avant) return;
    courant.current = apres;
    setEtat(apres);
    if (apres.texte !== avant.texte && ev.type !== "saisie") ecrireRef.current(apres.texte);
    if (!ecoute(avant.phase) && ecoute(apres.phase)) void demarrer(apres.session);
    else if (ecoute(avant.phase) && !ecoute(apres.phase) && ici.current?.session === avant.session) arreter(ici.current, ev.type === "clic");
  };

  // Le micro déjà refusé à ce site : le bouton éteint dès l'arrivée, sans rien demander.
  useEffect(() => {
    let fini = false;
    navigator.permissions
      ?.query({ name: "microphone" as PermissionName })
      .then((p) => {
        if (!fini && p.state === "denied") moteur.current.faire({ type: "micro-refuse" });
      })
      .catch(() => {});
    return () => {
      fini = true;
    };
  }, []);

  // Le texte changé ailleurs (un autre onglet) hors de l'écoute : la machine le reprend.
  useEffect(() => {
    if (!ecoute(courant.current.phase) && texte !== courant.current.texte) moteur.current.faire({ type: "saisie", texte });
  }, [texte]);

  // L'écran s'en va (Continuer, Passer, Précédent du navigateur) : tout est coupé, rien n'écrit plus dans les réponses.
  useEffect(() => {
    monte.current = true;
    const sockets = finales.current;
    return () => {
      monte.current = false;
      if (ici.current) arreter(ici.current, false);
      for (const [ws, minuterie] of sockets) {
        clearTimeout(minuterie);
        ws.onmessage = ws.onclose = null;
        ws.close();
      }
      sockets.clear();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- au démontage seulement
  }, []);

  const cliquer = useCallback(() => moteur.current.faire({ type: "clic" }), []);
  const saisir = useCallback((v: string) => {
    moteur.current.faire({ type: "saisie", texte: v });
    ecrireRef.current(v);
  }, []);
  /**
   * « Continuer » pendant l'écoute : la phrase en cours entre dans le texte, l'écoute s'arrête, et le texte complet est rendu
   * (les réponses de ce rendu ne l'ont pas encore).
   */
  const clore = useCallback((): string => {
    const e = courant.current;
    if (ecoute(e.phase)) moteur.current.faire({ type: "arret", session: e.session });
    return courant.current.texte;
  }, []);
  const barre = useCallback((i: number) => (el: HTMLElement | null) => {
    barresDom.current[i] = el;
  }, []);

  return { etat, cliquer, saisir, clore, barre };
}
