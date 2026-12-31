"use client";

import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from "react";
import { type AgentVu, type ChoixVoix, COULEUR_CLONE, couleurDe, type ListeVoix, PREMIER, voixDe } from "@/lib/clone-agents";
import { enPauseDansLaBarre, type EtatPause, estEtatPause } from "@/lib/clone-pause";
import type { Mascotte } from "@/lib/clone-premiers-pas";
import { avecVoixVoulues, remplace, voixReglee } from "@/lib/clone-voix";
import { TC } from "@/lib/textes-clone";
import { enteteCompte, useCompteOnglet } from "./compte-onglet";
import { cleSaisie, cleTransmis, oublierBrouillonsPartis } from "./etats";
import { FournirSommeil, VisageClone, VisageMascotte } from "./mascotte";
import type { Vie } from "./visages/visage";

// Les agents du titulaire dans le logiciel (lot A du multi-agents) : la liste lue à la porte par la console
// (/api/clone/agents), la fiche ouverte et la fenêtre « Nouvel agent ». La coquille les tient ; la barre, la fiche, la fenêtre
// et les bulles du clone (sa couleur) les lisent. Chaque geste relit la réponse de la route, jamais une supposition.

/** D'où la fiche naît (la toile : la bulle mesurée) ; à défaut, une pastille en haut, au milieu. */
export type Depart = { bw: number; bh: number; by: number };
type Issue = { ok: true; agent?: AgentVu } | { ok: false; erreur: string; champ?: string; /** Délai dépassé ou panne : l'écriture a pu aboutir quand même. */ douteux?: boolean };

type Contexte = {
  /** null tant qu'elle n'est pas lue (ou en panne) : la barre ne montre alors que le clone. */
  agents: AgentVu[] | null;
  relire: () => Promise<void>;
  /**
   * L'état du clone, celui du bandeau : lu avec la liste, et redit par chaque écran qui le lit. La liste, elle, ne porte que sa
   * pause, pas une coupure générale. null : pas lu.
   */
  etatClone: EtatPause | null;
  direEtatClone: (e: EtatPause) => void;
  /** Le numéro de l'image de chaque agent : une image importée changée se relit. */
  versions: Record<number, number>;
  /**
   * La fiche ouverte ; n : son ouverture (une réouverture pendant la fermeture en est une autre). `renommer` : ouverte sur son
   * nom à changer (le menu de la barre, Renommer).
   */
  fiche: { id: number; depart: Depart; n: number; renommer?: boolean } | null;
  ouvrirFiche: (id: number, depart?: Depart, renommer?: boolean) => void;
  /** Fermer cette ouverture-là seulement (n), puis rendre le focus à ce qui l'a ouverte. */
  fermerFiche: (n?: number) => void;
  creation: boolean;
  /** La spécialité déjà choisie à l'ouverture de « Nouvel agent » (la Marketplace), sinon null. */
  creationSpecialite: string | null;
  ouvrirCreation: (specialite?: string) => void;
  fermerCreation: () => void;
  creer: (corps: unknown) => Promise<Issue>;
  modifier: (id: number, corps: unknown) => Promise<Issue>;
  /** Les voix à choisir, lues une fois dès qu'un agent a une voix ; null tant qu'elles ne sont pas lues. */
  listeVoix: ListeVoix | null;
  /** Lire cette liste si elle manque encore ; false : en panne. */
  lireVoix: () => Promise<boolean>;
  /** Régler la voix d'un agent : `agents` la montre dans le geste, puis redevient ce que la porte rend. */
  reglerVoix: (id: number, choix: ChoixVoix) => Promise<Issue>;
  supprimer: (id: number) => Promise<Issue>;
  /**
   * Les agents que le titulaire a supprimés dans cet onglet (depuis leur fiche) : l'écran de l'un d'eux revient au clone. Un
   * agent disparu sans être ici a été supprimé ailleurs, et son écran le dit.
   */
  supprimes: ReadonlySet<number>;
};

const DEPART: Depart = { bw: 160, bh: 48, by: 12 };
const rien = async () => ({ ok: false as const, erreur: TC.erreurGenerale });
/** Exporté pour les essais d'un écran qui lit les agents (Utilisation) : ailleurs, `FournirAgents` et `useAgents`. */
export const AgentsContexte = createContext<Contexte>({
  agents: null,
  relire: async () => {},
  etatClone: null,
  direEtatClone: () => {},
  versions: {},
  fiche: null,
  ouvrirFiche: () => {},
  fermerFiche: () => {},
  creation: false,
  creationSpecialite: null,
  ouvrirCreation: () => {},
  fermerCreation: () => {},
  creer: rien,
  modifier: rien,
  listeVoix: null,
  lireVoix: async () => false,
  reglerVoix: rien,
  supprimer: rien,
  supprimes: new Set(),
});

export const useAgents = () => useContext(AgentsContexte);

/** La couleur des bulles du clone : celle choisie dans sa fiche, sinon le bleu de la toile. */
export function useCouleurClone(): string {
  const { agents } = useAgents();
  const clone = agents?.find((a) => a.id === PREMIER);
  return clone ? couleurDe(clone) : COULEUR_CLONE;
}

async function envoyer(chemin: string, methode: "POST" | "PUT" | "DELETE", corps?: unknown): Promise<{ statut: number; corps: Record<string, unknown> }> {
  const r = await fetch(chemin, {
    method: methode,
    headers: { ...(corps === undefined ? {} : { "content-type": "application/json" }), ...enteteCompte() },
    body: corps === undefined ? undefined : JSON.stringify(corps),
  }).catch(() => null);
  const c = ((await r?.json().catch(() => null)) ?? {}) as Record<string, unknown>;
  return { statut: r?.status ?? 0, corps: c };
}
const echec = (c: Record<string, unknown>): Issue => ({ ok: false, erreur: typeof c.erreur === "string" ? c.erreur : TC.erreurGenerale, ...(typeof c.champ === "string" ? { champ: c.champ } : {}) });

/** L'adresse de la photo d'un agent ; `version` : combien de fois elle a changé depuis l'ouverture de la page. */
const photoDe = (id: number, version: number) => `/api/clone/agents/${id}/image${version ? `?v=${version}` : ""}`;

/** Attend que cette photo soit prête à s'afficher, trois secondes au plus. */
async function photoPrete(src: string): Promise<void> {
  const photo = new Image();
  photo.src = src;
  await Promise.race([photo.decode().catch(() => {}), new Promise((f) => setTimeout(f, 3000))]);
}

export function FournirAgents({ children, avantFiche }: { children: React.ReactNode; /** Téléphone : la liste se referme pour montrer la fiche. */ avantFiche: () => void }) {
  const [agents, setAgents] = useState<AgentVu[] | null>(null);
  const [etatClone, setEtatClone] = useState<EtatPause | null>(null);
  const [versions, setVersions] = useState<Record<number, number>>({});
  const [fiche, setFiche] = useState<Contexte["fiche"]>(null);
  const [creation, setCreation] = useState(false);
  const [creationSpecialite, setCreationSpecialite] = useState<string | null>(null);
  const [supprimes, setSupprimes] = useState<ReadonlySet<number>>(new Set());
  const compte = useCompteOnglet();
  const ouvertures = useRef(0);
  // Ce qui avait le focus avant la fiche : il le retrouve à sa fermeture.
  const origine = useRef<HTMLElement | null>(null);
  // Une relecture partie plus tôt, arrivée après une plus récente, ne ramène pas une liste dépassée.
  const demandee = useRef(0);
  const appliquee = useRef(0);
  const enVol = useRef(0);
  const oublierPartis = useCallback(
    (presents: readonly number[]) => {
      if (!compte) return;
      try {
        oublierBrouillonsPartis(sessionStorage, compte, presents);
      } catch {
        // le stockage refusé : rien n'y est gardé
      }
    },
    [compte],
  );
  // L'état du clone, dit par un écran ou lu ici : une lecture partie avant le dernier mot ne le reprend pas.
  const motEtat = useRef(0);
  const direEtatClone = useCallback((e: EtatPause) => {
    motEtat.current++;
    setEtatClone(e);
  }, []);
  const lireEtatClone = useCallback(async () => {
    const n = ++motEtat.current;
    const r = await fetch("/api/clone/pause", { cache: "no-store", headers: enteteCompte() }).catch(() => null);
    const c = r?.ok ? ((await r.json().catch(() => null)) as { etat?: unknown } | null) : null;
    if (n === motEtat.current && estEtatPause(c?.etat)) setEtatClone(c.etat);
  }, []);
  const relire = useCallback(async () => {
    void lireEtatClone();
    const n = ++demandee.current;
    enVol.current++;
    const r = await fetch("/api/clone/agents", { cache: "no-store", headers: enteteCompte() }).catch(() => null);
    const l = r?.ok ? ((await r.json().catch(() => null)) as AgentVu[] | null) : null;
    enVol.current--;
    if (Array.isArray(l) && n > appliquee.current) {
      appliquee.current = n;
      setAgents(l);
      // La liste entière, lue à la porte : le message en cours pour un agent qui n'y est plus (supprimé ailleurs) ne reste
      // pas dans l'onglet.
      oublierPartis(l.map((a) => a.id));
    }
  }, [oublierPartis, lireEtatClone]);
  useEffect(() => {
    // La première lecture, au montage de la coquille.
    void relire();
  }, [relire]);
  // Une première lecture en panne : relue au retour sur la fenêtre, plutôt que d'attendre un rechargement.
  useEffect(() => {
    if (agents) return;
    const f = () => void relire();
    window.addEventListener("focus", f);
    return () => window.removeEventListener("focus", f);
  }, [agents, relire]);

  // Un agent rendu par une écriture remplace le sien dans la liste ; la relecture suit.
  const poser = useCallback((a: AgentVu) => {
    appliquee.current = ++demandee.current;
    setAgents((l) => (l ? (l.some((x) => x.id === a.id) ? l.map((x) => (x.id === a.id ? a : x)) : [...l, a].sort((x, y) => x.id - y.id)) : [a]));
  }, []);
  // Son image et la voix qui peut la suivre, rien d'autre : pendant qu'on l'attendait, il a pu être renommé ou supprimé.
  const poserImage = useCallback(({ id, image, voix }: AgentVu) => {
    appliquee.current = ++demandee.current;
    setAgents((l) => l?.map((x) => (x.id === id ? { ...x, image, voix } : x)) ?? l);
    setVersions((v) => ({ ...v, [id]: (v[id] ?? 0) + 1 }));
  }, []);

  // Les voix d'un même agent partent l'une après l'autre. Ses autres écritures n'attendent que la voix en route ; sans elle,
  // elles partent dans le geste.
  const voixEnRoute = useRef(new Map<number, Promise<unknown>>());
  const apresLaVoix = useCallback(<T,>(id: number, faire: () => Promise<T>): Promise<T> => {
    const avant = voixEnRoute.current.get(id);
    return avant ? avant.then(faire) : faire();
  }, []);
  // Les réglages rendus par la porte, dans l'ordre : une modification partie avant l'un d'eux peut ne pas le porter.
  const voixRendues = useRef<{ id: number; choix: ChoixVoix; rendue: AgentVu["voix"] }[]>([]);

  const [listeVoix, setListeVoix] = useState<ListeVoix | null>(null);
  const lectureVoix = useRef<Promise<boolean> | null>(null);
  const lireVoix = useCallback(() => {
    lectureVoix.current ??= (async () => {
      const r = await fetch("/api/clone/voix", { cache: "no-store", headers: enteteCompte() }).catch(() => null);
      const l = r?.ok ? voixDe(await r.json().catch(() => null)) : null;
      // En panne : relue à la prochaine demande.
      if (!l) lectureVoix.current = null;
      else setListeVoix(l);
      return !!l;
    })();
    return lectureVoix.current;
  }, []);
  // Lue avant qu'une fiche ne s'ouvre : sa ligne Voix ne saute pas.
  const uneVoix = !!agents?.some((a) => a.voix);
  useEffect(() => {
    if (uneVoix) void lireVoix();
  }, [uneVoix, lireVoix]);

  // La voix que chaque agent attend de la porte, montrée par-dessus la sienne ; et ce qui n'est pas encore parti.
  const [voulues, setVoulues] = useState<Readonly<Record<number, ChoixVoix | null>>>({});
  const aEnvoyer = useRef(new Map<number, ChoixVoix>());
  const reglerVoix = useCallback(
    (id: number, choix: ChoixVoix): Promise<Issue> => {
      aEnvoyer.current.set(id, { ...aEnvoyer.current.get(id), ...choix });
      setVoulues((v) => ({ ...v, [id]: { ...v[id], ...choix } }));
      const p = apresLaVoix(id, async (): Promise<Issue> => {
        const voix = aEnvoyer.current.get(id);
        // Déjà parti avec un choix voisin.
        if (!voix) return { ok: true };
        aEnvoyer.current.delete(id);
        const r = await envoyer(`/api/clone/agents/${id}`, "PUT", { voix });
        const suite = aEnvoyer.current.get(id) ?? null;
        setVoulues((v) => ({ ...v, [id]: suite }));
        if (r.statut === 200 && r.corps.id === id) {
          // La voix seule : pendant sa route, l'image ou le prénom ont pu changer, ou l'agent être supprimé.
          const { voix: rendue } = r.corps as unknown as AgentVu;
          voixRendues.current.push({ id, choix: voix, rendue });
          appliquee.current = ++demandee.current;
          setAgents((l) => l?.map((x) => (x.id === id ? { ...x, voix: voixReglee(x.voix, voix, rendue) } : x)) ?? l);
          // Une relecture en vol vient d'être dépassée.
          if (enVol.current) void relire();
          return { ok: true };
        }
        void relire();
        return remplace(voix, suite) ? { ok: true } : echec(r.corps);
      });
      voixEnRoute.current.set(id, p);
      void p.finally(() => {
        if (voixEnRoute.current.get(id) === p) voixEnRoute.current.delete(id);
      });
      return p;
    },
    [apresLaVoix, relire],
  );
  const montres = useMemo(() => avecVoixVoulues(agents, voulues, listeVoix), [agents, voulues, listeVoix]);

  const valeur = useMemo<Contexte>(
    () => ({
      agents: montres,
      relire,
      etatClone,
      direEtatClone,
      versions,
      fiche,
      ouvrirFiche: (id, depart, renommer) => {
        // La liste pas encore lue (ou en panne) : relue, la fiche s'ouvre dès qu'elle arrive.
        if (!agents) void relire();
        avantFiche();
        const a = document.activeElement;
        if (!fiche) origine.current = a instanceof HTMLElement && a !== document.body ? a : null;
        setFiche({ id, depart: depart ?? DEPART, n: ++ouvertures.current, renommer });
      },
      fermerFiche: (n) => {
        if (n !== undefined && fiche?.n !== n) return;
        setFiche(null);
        const o = origine.current;
        origine.current = null;
        // Le focus déjà posé ailleurs (la saisie, où une demande vient d'arriver) y reste.
        const a = document.activeElement;
        if (a && a !== document.body && !a.closest(".ag-fiche")) return;
        if (o?.isConnected) o.focus({ preventScroll: true });
      },
      creation,
      creationSpecialite,
      ouvrirCreation: (specialite) => {
        if (!agents) void relire();
        setFiche(null);
        setCreationSpecialite(specialite ?? null);
        setCreation(true);
      },
      fermerCreation: () => setCreation(false),
      creer: async (corps) => {
        const r = await envoyer("/api/clone/agents", "POST", corps);
        if (r.statut !== 201 || typeof r.corps.id !== "number") {
          // Hors d'un champ refusé, la liste est relue : un agent né malgré l'échec s'y montre.
          if (r.statut !== 400) void relire();
          // Une issue inconnue (réseau coupé, panne ou délai de la porte, 201 illisible) : l'agent a pu naître. Un refus net
          // (400, 401, 403, 409, 413) n'a rien créé.
          const inconnue = r.statut === 0 || r.statut >= 500 || r.statut === 201;
          return inconnue ? { ...echec(r.corps), douteux: true } : echec(r.corps);
        }
        const a = r.corps as unknown as AgentVu;
        poser(a);
        return { ok: true, agent: a };
      },
      modifier: async (id, corps) => {
        let depart = 0;
        const r = await apresLaVoix(id, () => {
          depart = voixRendues.current.length;
          return envoyer(`/api/clone/agents/${id}`, "PUT", corps);
        });
        if (r.statut !== 200 || r.corps.id !== id) {
          void relire();
          return echec(r.corps);
        }
        const a = r.corps as unknown as AgentVu;
        const image = !!corps && typeof corps === "object" && "image" in corps;
        // Le visage d'avant reste jusqu'à ce que la photo soit là : sinon, un rond vide le temps qu'elle arrive.
        if (image && a.image && "importee" in a.image) await photoPrete(photoDe(id, (versions[id] ?? 0) + 1));
        // Sa voix, avec les réglages rendus depuis son départ, l'attente de la photo comprise.
        for (const v of voixRendues.current.slice(depart)) if (v.id === id) a.voix = voixReglee(a.voix, v.choix, v.rendue);
        if (image) poserImage(a);
        else poser(a);
        return { ok: true, agent: a };
      },
      listeVoix,
      lireVoix,
      reglerVoix,
      supprimes,
      supprimer: async (id) => {
        const r = await apresLaVoix(id, () => envoyer(`/api/clone/agents/${id}`, "DELETE"));
        // Déjà supprimé ailleurs (404) : il n'est plus là, comme voulu.
        if (r.statut !== 200 && r.statut !== 404) return echec(r.corps);
        appliquee.current = ++demandee.current;
        setAgents((l) => l?.filter((x) => x.id !== id) ?? l);
        // Ce qui lui était écrit ne reste pas, même si la relecture qui suit échoue.
        try {
          if (compte) for (const k of [cleSaisie(compte, id), cleTransmis(compte, id)]) sessionStorage.removeItem(k);
        } catch {
          // le stockage refusé : rien n'y est gardé
        }
        setSupprimes((s) => new Set(s).add(id));
        setFiche((f) => (f?.id === id ? null : f));
        void relire();
        return { ok: true };
      },
    }),
    [agents, montres, relire, etatClone, direEtatClone, versions, fiche, creation, creationSpecialite, listeVoix, lireVoix, reglerVoix, apresLaVoix, supprimes, compte, poser, poserImage, avantFiche],
  );
  return (
    <AgentsContexte.Provider value={valeur}>
      <FournirSommeil value={enPauseDansLaBarre(etatClone, agents)}>{children}</FournirSommeil>
    </AgentsContexte.Provider>
  );
}

/** Le visage d'un agent : le clone comme partout, une mascotte, ou son image importée dans un rond. En pause, il a les yeux fermés. */
export function VisageAgent({ agent, className = "size-10", version = 0, humeur, ...vie }: Partial<Vie> & { agent: AgentVu; className?: string; version?: number }) {
  if (agent.premier) return <VisageClone className={className} humeur={humeur} {...vie} />;
  if (agent.image && "importee" in agent.image)
    return (
      // eslint-disable-next-line @next/next/no-img-element -- l'image du titulaire, servie par la console depuis la porte
      <img
        src={photoDe(agent.id, version)}
        alt=""
        aria-hidden
        draggable={false}
        className={`block flex-none rounded-full bg-c-champ object-cover select-none ${className}`}
      />
    );
  const nom = (agent.image && "mascotte" in agent.image ? agent.image.mascotte : "Zephi") as Mascotte;
  return <VisageMascotte nom={nom} className={className} humeur={humeur ?? (agent.pause ? "dort" : undefined)} {...vie} />;
}
