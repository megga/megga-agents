"use client";

import { useRouter } from "next/navigation";
import { Fragment, useCallback, useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore } from "react";
import { enteteCompte, useCompteOnglet } from "@/components/clone/compte-onglet";
import { cleSaisie, cleTransmis, Panne } from "@/components/clone/etats";
import { useAgents } from "@/components/clone/agents";
import { ConfieeEnCours, LigneConfiee } from "@/components/clone/confiee";
import { aEnvoyerDe, COLONNE, CloneEcrit, FIL, Interlocuteur, type MenuBulle, MESSAGE_MAX, MessageClone, MessageMoi, Saisie } from "@/components/clone/fil";
import { type Ouverture, useMenuContexte } from "@/components/clone/menu-contexte";
import { useProfilClone } from "@/components/clone/mascotte";
import { GroupePhotos, PhotoSeule, type PhotoVue, PlateauPhotos, VoirPhotos } from "@/components/clone/photos";
import { ApercuPiece, PieceMessage, type PieceChoisie } from "@/components/clone/pieces";
import { eclater, useCible, viser } from "@/lib/clone-cible";
import { envoisRetrouves, estLeMessage, fusionnerBulles, joursDuFil } from "@/lib/clone-fil";
import { type AgentVu, PREMIER } from "@/lib/clone-agents";
import { demandeIntacte, ecranDemande, TSF } from "@/lib/clone-savoir-faire";
import { annonceDesChoix, type CarteChoix, cartesChoix, memeQuestion, RELIRE_SUITE_MS, suiteDuChoix } from "@/lib/clone-choix";
import { agentConfie, annonceDesConfiees, type CarteConfiee, cartesConfiees, peutConfier } from "@/lib/clone-confiee";
import { lignesDuMessage, texteTransmis } from "@/lib/clone-menu";
import { cibleDocument, cibleMessage } from "@/lib/clone-recherche";
import { signalerReponse } from "@/lib/clone-onglet";
import { type CarteConnexion, cartesConnexion, type ServeurOutils } from "@/lib/clone-outils";
import { adresseDocument, codesDuPlateau, estCodePiece, IMAGES_VUES, nomEnvoye, nomPiece, type PieceVue, piecesDe, texteDuRefus, verifierPiece } from "@/lib/clone-pieces";
import { estImage, photosDe, PHOTOS_PERDUES, SERVICE_AGENCE, texteDuRefusPhoto, type VuePhoto } from "@/lib/clone-photos";
import { type CarteDeRoutine, type CarteRoutine as Routine, cartesRoutine, phrasesDesRoutines } from "@/lib/clone-routines";
import { confieeDuMessage, suivreConfiee, type TacheConfiee } from "@/lib/clone-taches";
import { aDeclarer, composer, corpsDuMessage, lireGardes, reprendre, saisir, type Geste, type Saisie as EtatSaisie } from "@/lib/clone-transmis";
import { direSessionExpiree } from "@/lib/preuve";
import { TC } from "@/lib/textes-clone";
import { CarteQuestion } from "./choix";
import { CarteApp } from "./connexion";
import { type PhotoChoisie, useDepotPhotos, useTri, vueLocale } from "./depot-photos";
import { CarteRoutine } from "./routine";
import { lireFuseau, rien } from "./argent-commun";
import { lireJson, poster } from "./gestes";

// La conversation avec son clone (lot C1.5b) : lue à la porte par /api/clone/conversation, chaque message remis par
// /api/clone/messages ; la réponse arrive d'un bloc, quand elle est prête (choix de Julien du 22.11.2026). Après un échec,
// la conversation est relue à la porte, qui fait foi : un message déjà traité n'est jamais à renvoyer. Une réponse peut porter
// des cartes : une application à connecter (connexion.tsx), avec son état relu dans la liste des outils. Un message peut porter
// des pièces jointes (lot H, components/clone/pieces.tsx) : choisies au trombone, elles attendent au-dessus du champ et partent
// avec lui dans un formulaire. Comme la toile, chaque pièce a sa bulle (sa barre d'envoi dedans), puis vient celle du texte ;
// un clic ouvre son aperçu. Le clone les garde en documents de l'agent. Quand le clone confie un travail à un agent, une
// ligne le dit à la place de ses trois points, puis au-dessus de sa bulle (components/clone/confiee.tsx). Une réponse peut aussi proposer une routine (la
// routine dite, routine.tsx) : sa carte, et dans la bulle, la borne de la demande ou les 20 routines atteintes (la toile). Elle
// peut enfin s'arrêter sur une question à choix (choix.tsx) : le choix fait, la demande repart chez le clone, et la conversation
// est relue jusqu'à sa suite. Un message écrit à la place ferme la question à la porte.
//
// La même conversation sert pour un agent (docs/clones-et-agents.md, lot 2) : ses messages vont à /api/clone/agents/:id, ses
// bulles portent son visage et sa couleur. La conversation du clone et celle d'un agent ne se mêlent jamais : chacune lit la
// sienne à la porte.

/** Ce que la conversation du clone reçoit quand la réponse d'un agent lui est remise (lib/clone-cible.ts). */
const ECRAN_TRANSMIS = "transmis";

/** Où la conversation se lit et s'écrit : le clone, ou l'un des agents. */
const VOIE_CLONE = "/api/clone";
const voieDe = (agent: AgentVu | undefined) => (agent ? `/api/clone/agents/${agent.id}` : VOIE_CLONE);

/** La saisie vide : aucun texte, rien de transmis. */
const SAISIE_VIDE: EtatSaisie = { texte: "", transmis: [], vides: [] };

/** `le` : la date du message, rendue par la porte. Elle sert aux intitulés de jour du fil (la toile, Main : `.jour`). */
/** `cle` : sa clé à l'écran, celle de la bulle locale qu'il a remplacée (lib/clone-fil.ts) ; sinon, son `id`. */
/** `transmis` : sur un message pas encore parti (hors ligne), les textes d'agents qu'il porte, pour son renvoi. */
type Echange = { id: number | string; cle?: string; auteur: "titulaire" | "clone"; texte: string; le?: string; confiees?: CarteConfiee[]; cartes?: CarteConnexion[]; routines?: CarteDeRoutine[]; choix?: CarteChoix[]; pieces?: PieceVue[]; photos?: VuePhoto[]; transmis?: readonly string[] };

/**
 * Un message envoyé : son texte, ses pièces, et les textes d'agents qui y ont été posés (lib/clone-transmis.ts). Un renvoi,
 * après « Non envoyé », les reprend tels quels.
 */
type Envoi = { t: string; pieces: readonly PieceChoisie[]; photos: readonly PhotoChoisie[]; transmis: readonly string[] };

/** De quoi reconnaître à la porte un message parti : son texte, son nombre de pièces, ses photos, et le dernier échange connu à son envoi. */
type MessageParti = { t: string; n: number; photos: readonly string[]; connu: number };

/** La réponse d'un envoi : son statut et son corps lu ; null si rien n'est revenu (réseau, délai). */
type Retour = { status: number; ok: boolean; corps: { reponse?: string; erreur?: string; cartes?: unknown; attente?: string; code?: unknown; piece?: unknown } | null } | null;

/** Un message en JSON, comme avant le lot H ; `transmis` : ce qu'il déclare à la porte, quand un agent y a été transmis ; `photos` : celles qu'il porte, déjà déposées. */
async function posterTexte(voie: string, t: string, transmis: readonly string[], photos: readonly string[]): Promise<Retour> {
  const r = await fetch(`${voie}/messages`, { method: "POST", headers: { "content-type": "application/json", ...enteteCompte() }, body: JSON.stringify(corpsDuMessage(t, transmis, photos)) }).catch(() => null);
  if (!r) return null;
  return { status: r.status, ok: r.ok, corps: (await r.json().catch(() => null)) as NonNullable<Retour>["corps"] };
}

/** Un message et ses pièces, en formulaire : sa progression suit l'envoi des octets (fetch ne la donne pas). */
function posterFormulaire(voie: string, f: FormData, progres: (p: number) => void): Promise<Retour> {
  return new Promise((fin) => {
    const x = new XMLHttpRequest();
    x.open("POST", `${voie}/messages`);
    for (const [k, v] of Object.entries(enteteCompte())) x.setRequestHeader(k, v);
    x.upload.onprogress = (e) => e.lengthComputable && progres(Math.min(99, Math.round((e.loaded / e.total) * 100)));
    x.upload.onload = () => progres(100);
    x.onload = () => {
      let corps: NonNullable<Retour>["corps"] = null;
      try {
        corps = JSON.parse(x.responseText) as NonNullable<Retour>["corps"];
      } catch {
        // un corps illisible : le statut suffit
      }
      // La session expirée ouvre sa fenêtre, comme un 401 reçu par fetch (components/clone/etats.tsx, SessionExpiree).
      direSessionExpiree(x.status);
      fin({ status: x.status, ok: x.status >= 200 && x.status < 300, corps });
    };
    x.onerror = x.ontimeout = x.onabort = () => fin(null);
    x.send(f);
  });
}

/**
 * Une pièce choisie, relue comme la route la relira : son nom propre, son propre refus (taille, type, nom, vide), et, pour une
 * image que le navigateur dessine, son adresse locale (la toile : URL.createObjectURL), rendue quand la pièce s'en va.
 */
let rangPiece = 0;
function choisie(f: File): PieceChoisie {
  const v = verifierPiece({ nom: f.name, taille: f.size, type: f.type });
  const src = IMAGES_VUES.includes(f.type) ? URL.createObjectURL(f) : undefined;
  return { k: `p${++rangPiece}`, fichier: f, nom: "piece" in v ? v.piece.nom : (nomPiece(f.name) ?? f.name), taille: f.size, ...(src ? { src } : {}), code: "code" in v ? v.code : null };
}

/**
 * Une page de la conversation : les échanges à montrer, et, d'après la page brute, s'il y en a de plus anciens et d'où
 * remonter. Une réponse de l'accueil faite seulement de cartes (lot C2.3) n'a pas de texte : rien à montrer ici, mais elle
 * compte pour la page (sinon « plus anciens » disparaîtrait, ou la remontée tournerait sur place).
 */
/** Une page lue ; "introuvable" : l'agent de la conversation n'existe plus ; null : une panne. */
type Page = { l: Echange[]; plein: boolean; premier: number | string | null };
async function lire(voie: string, avant?: number | string): Promise<Page | "introuvable" | null> {
  const r = await fetch(`${voie}/conversation${avant ? `?avant=${avant}` : ""}`, { cache: "no-store", headers: enteteCompte() }).catch(() => null);
  // L'agent n'existe plus (supprimé ailleurs) : ce n'est pas une panne, l'écran le dit (la liste des agents relue).
  if (r?.status === 404 && voie !== VOIE_CLONE) return "introuvable";
  if (!r?.ok) return null;
  const brut = ((await r.json().catch(() => null)) as { echanges: (Echange & { cartes?: unknown; pieces?: unknown; photos?: unknown })[] } | null)?.echanges;
  if (!brut) return null;
  // Seules les cartes d'une réponse du clone qui proposent une application ou une routine, ou qui posent une question ; une
  // réponse faite seulement d'elles se montre.
  // Les pièces d'un message du titulaire : leur nom et leur taille ; un message fait seulement d'elles se montre.
  const l = brut.map((e): Echange => {
    const pieces = e.auteur === "titulaire" ? piecesDe(e.pieces) : [];
    const photos = e.auteur === "titulaire" ? photosDe(e.photos) : [];
    const cartes = e.auteur === "clone" ? { confiees: voie === VOIE_CLONE ? cartesConfiees(e.cartes) : [], cartes: cartesConnexion(e.cartes), routines: cartesRoutine(e.cartes), choix: cartesChoix(e.cartes) } : {};
    return { id: e.id, auteur: e.auteur, texte: e.texte, ...(e.le ? { le: e.le } : {}), ...cartes, ...(pieces.length ? { pieces } : {}), ...(photos.length ? { photos } : {}) };
  });
  return { l: l.filter((e) => e.texte.trim() || e.confiees?.length || e.cartes?.length || e.routines?.length || e.choix?.length || e.pieces?.length || e.photos?.length), plein: brut.length >= 50, premier: brut[0]?.id ?? null };
}

/** L'heure de l'onglet, en millisecondes : elle ne recule pas quand l'horloge de l'appareil est réglée. */
const instant = () => performance.now();

/** Ce que le clone attend d'un agent ; null si rien, undefined sur une panne (la ligne reste comme elle était). */
async function lireConfiee(envoye: number): Promise<TacheConfiee | null | undefined> {
  const r = await fetch("/api/clone/taches", { cache: "no-store", headers: enteteCompte() }).catch(() => null);
  const ecoule = instant() - envoye;
  const v: unknown = r?.ok ? await r.json().catch(() => undefined) : undefined;
  return v === undefined ? undefined : confieeDuMessage(v, ecoule);
}

/** Le fil est au bas : le repos au bas laisse jusqu'à 16 px de marge. */
const estAuBas = (d: HTMLElement) => d.scrollHeight - d.scrollTop - d.clientHeight < 24;

/** L'état de chaque application, relu dans la liste des outils : une carte sans état propose de la connecter. */
async function lireEtats(): Promise<Map<string, string> | null> {
  const l = await lireJson<ServeurOutils[]>("/api/clone/outils/liste");
  return l ? new Map(l.map((s) => [s.id, s.etat])) : null;
}

/**
 * retour : le retour de l'écran de connexion d'une application, partie de sa carte dans la conversation ; service : cette
 * carte, où le retour s'affiche (sinon, sous la conversation). cloneAttend : le clone attend (lot 3 de l'audit, 3.5) ; il ne
 * lit plus et n'agit plus, la saisie se retire (l'avis de l'argent, au-dessus, dit pourquoi). agent : la conversation est
 * celle de cet agent, et non celle du clone ; l'écran qui la monte la remonte quand l'agent change (sa clé).
 */
export function Conversation({ retour = null, service = null, cloneAttend = false, agent }: { retour?: "branche" | "refuse" | "erreur" | null; service?: string | null; cloneAttend?: boolean; agent?: AgentVu }) {
  const router = useRouter();
  // Fixée au montage : la conversation d'un autre agent est un autre montage.
  const [voie] = useState(() => voieDe(agent));
  // Le message en cours se garde par compte et par conversation (etats.tsx, cleSaisie) : celui d'un agent ne revient pas chez
  // le clone, ni celui d'un compte chez un autre. Hors de la coquille (aucun compte connu), rien n'est gardé.
  const compte = useCompteOnglet();
  const saisieGardee = compte ? cleSaisie(compte, agent?.id) : null;
  const transmisGardes = compte ? cleTransmis(compte, agent?.id) : null;
  const { agents, relire: relireAgents } = useAgents();
  // Un texte remis par un agent est arrivé dans la saisie : le brouillon gardé du clone le suit, au lieu d'être écrasé.
  const transmisRecu = useRef(false);
  /** Une page de cette conversation, ou null ; l'agent disparu, la liste des agents est relue et l'écran le dit. */
  const lirePage = useCallback(
    async (avant?: number | string): Promise<Page | null> => {
      const lue = await lire(voie, avant);
      if (lue !== "introuvable") return lue;
      void relireAgents();
      return null;
    },
    [voie, relireAgents],
  );
  const [echanges, setEchanges] = useState<Echange[]>([]);
  // Le fuseau du titulaire, celui que son navigateur annonce : les journées du fil sont les siennes. `lireFuseau` rend
  // « fuseau|année » : seule la première moitié est un fuseau (comme Forfait et crédits et l'avis de l'argent).
  const [fuseau = "UTC"] = useSyncExternalStore(rien, lireFuseau, () => "UTC").split("|");
  // L'état de chaque application ; null tant qu'il n'a pas été lu.
  const [etats, setEtats] = useState<Map<string, string> | null>(null);
  const [plusAnciens, setPlusAnciens] = useState(false);
  const [charge, setCharge] = useState(false);
  // Le message en cours, et ce que « Transmettre » y a posé (lib/clone-transmis.ts) : la liste suit le texte partout où il va
  // (gardé dans l'onglet, rendu au champ après un refus), et part avec lui, déclarée à la porte.
  const [saisie, setSaisie] = useState<EtatSaisie>(SAISIE_VIDE);
  const texte = saisie.texte;
  const ecrire = useCallback((t: string, geste?: Geste) => setSaisie((s) => saisir(s, t, geste)), []);
  const [attend, setAttend] = useState(false);
  const [synchro, setSynchro] = useState(false);
  // Un choix vient de partir : la suite de la demande est attendue (guetterSuite). La saisie reste ouverte.
  const [suite, setSuite] = useState(false);
  /** La question répondue dont cette suite est attendue, et le dernier échange connu à ce moment ; null quand rien n'est attendu. */
  const suiteDe = useRef<{ connu: number; carte: CarteChoix } | null>(null);
  // La tâche confiée à un agent pendant l'attente ; celle que le titulaire a demandé d'arrêter ; le souci de cet arrêt.
  const [confiee, setConfiee] = useState<TacheConfiee | null>(null);
  const [arret, setArret] = useState<string | null>(null);
  const [souciArret, setSouciArret] = useState<string | null>(null);
  // Connectée, la carte le dit ; un souci s'écrit sur sa carte, ou ici quand on ne sait pas laquelle.
  const [erreur, setErreur] = useState<string | null>(service ? null : retour === "refuse" ? TC.outilRefuse : retour === "erreur" ? TC.erreurGenerale : null);
  // Le retour sur sa carte, le temps de la session de l'écran (l'adresse redevient celle de la conversation).
  const [retourCarte] = useState(service && (retour === "refuse" || retour === "erreur") ? { service, retour } : null);
  const [annonce, setAnnonce] = useState("");
  // La conversation illisible au chargement (la porte n'a pas répondu) ; et les messages partis hors ligne, jamais arrivés.
  const [illisible, setIllisible] = useState(false);
  const [nonEnvoyes, setNonEnvoyes] = useState<ReadonlySet<string>>(new Set());
  // Les pièces qui attendent au-dessus du champ ; la progression de l'envoi de chaque message qui en porte (0 à 100).
  const [pieces, setPieces] = useState<PieceChoisie[]>([]);
  // Les photos d'une annonce : chacune se dépose seule dès qu'elle est jointe (depot-photos.ts) ; et celles ouvertes en entier.
  const depot = useDepotPhotos(agent?.id ?? PREMIER);
  const [entieres, setEntieres] = useState<{ photos: readonly PhotoVue[]; rang: number | null }>({ photos: [], rang: null });
  const ouvertes = useRef<string[]>([]);
  const rendreOuvertes = useCallback(() => {
    for (const src of ouvertes.current) URL.revokeObjectURL(src);
    ouvertes.current = [];
  }, []);
  useEffect(() => rendreOuvertes, [rendreOuvertes]);
  const [progres, setProgres] = useState<Readonly<Record<string, number>>>({});
  // La pièce dont l'aperçu est ouvert ; gardée pendant que la fenêtre se ferme.
  const [apercu, setApercu] = useState<{ piece: PieceVue; ouvert: boolean } | null>(null);
  const fond = useRef<HTMLDivElement>(null);
  const zone = useRef<HTMLTextAreaElement>(null);
  const defile = useRef<HTMLDivElement>(null);
  /** Le titulaire est au bas du fil : une ligne qui vient ou grandit y reste. Remonté lire, il n'est pas ramené. */
  const auBas = useRef(true);
  // Une remontée en cours ; et, après elle, la hauteur d'avant, pour garder sous les yeux le message qu'on lisait.
  const remonte = useRef(false);
  const hauteurAvant = useRef<number | null>(null);
  const incertain = useRef(false);
  const envois = useRef(0);
  /** Quand le dernier message est parti (`instant`) : une tâche commencée avant n'est pas la sienne. */
  const envoye = useRef(0);
  const enAttente = useRef(new Map<string, { t: string; n: number; photos: readonly string[]; connu: number; pieces: readonly PieceChoisie[] }>());
  const plusAncien = useRef<number | string | null>(null);
  // Les pièces de chaque bulle locale, gardées le temps de l'envoi : un renvoi ou un refus les reprend.
  const fichiers = useRef(new Map<string, { pieces: readonly PieceChoisie[]; photos: readonly PhotoChoisie[] }>());
  // Les adresses locales des images choisies : chacune rendue quand sa pièce s'en va, toutes quand la conversation se ferme.
  const images = useRef(new Set<string>());
  // Le menu d'un message (la toile, Main : menuMsg) : au clic droit, à l'appui long au téléphone. La sélection faite dans la
  // bulle avant le clic droit est gardée (le navigateur la remplacerait par le mot cliqué) ; « Copié » passe au-dessus de la
  // saisie, seulement si la copie a réussi.
  const profil = useProfilClone();
  const { ouvrir: ouvrirMenu, appui, menu } = useMenuContexte();
  const selAvant = useRef<{ t: number; el: Element; texte: string } | null>(null);
  const [note, setNote] = useState<{ n: number; t: string } | null>(null);
  const noteFin = useRef<ReturnType<typeof setTimeout>>(undefined);
  useEffect(() => () => clearTimeout(noteFin.current), []);
  const noter = useCallback((t: string) => {
    clearTimeout(noteFin.current);
    setNote((x) => ({ n: (x?.n ?? 0) + 1, t }));
    noteFin.current = setTimeout(() => setNote(null), 1600);
  }, []);
  const copier = useCallback(
    (t: string) => {
      const fini = (ok: boolean) => {
        if (ok) noter(TC.menuMessage.copie);
      };
      // Sans presse-papiers (adresse non sécurisée, refus), l'ancienne commande, comme la toile.
      const secours = () => {
        let ok = false;
        const z = document.createElement("textarea");
        z.value = t;
        z.setAttribute("readonly", "");
        z.style.cssText = "position:fixed;top:0;left:0;opacity:0;pointer-events:none";
        try {
          document.body.appendChild(z);
          z.select();
          ok = document.execCommand("copy");
        } catch {
          ok = false;
        } finally {
          // Jamais laissé dans la page avec le texte copié.
          z.remove();
        }
        fini(ok);
      };
      if (navigator.clipboard?.writeText) navigator.clipboard.writeText(t).then(() => fini(true), secours);
      else secours();
    },
    [noter],
  );
  /** Le document téléchargé là où il est relayé, au seul titulaire, sous son nom (la porte l'envoie en pièce jointe). */
  const telecharger = useCallback((d: { id: number; nom: string }) => {
    const a = document.createElement("a");
    a.href = adresseDocument(d.id);
    a.download = d.nom;
    a.rel = "noopener";
    document.body.appendChild(a);
    a.click();
    a.remove();
  }, []);
  /** Le menu d'une bulle ; aucun pour une bulle sans rien à offrir, qui garde celui du système (et son appui long). */
  /**
   * `remise` : la bulle est la réponse d'un agent, que le titulaire peut remettre au clone (docs/clones-et-agents.md, levier 2).
   * Elle part dans la saisie du clone, précédée du prénom de l'agent : le titulaire dit ce qu'il en attend et l'envoie
   * lui-même. Rien n'est envoyé pour lui, et le clone ne reçoit rien qu'il n'ait relu.
   */
  function menuDe(titre: string, texte: string, piece?: PieceVue, remise = false): MenuBulle | undefined {
    const doc = piece?.id !== undefined ? { id: piece.id, nom: piece.nom } : undefined;
    const sans = { copier: () => undefined, telecharger: () => undefined };
    if (!lignesDuMessage({ texte, document: doc }, sans, TC.menuMessage).length) return undefined;
    // Pas quand le clone attend (crédits épuisés, essai fini) : sa conversation n'a plus de saisie où poser le texte.
    const transmettre =
      remise && agent && !cloneAttend
        ? (t: string) => {
            viser({ ecran: ECRAN_TRANSMIS, id: texteTransmis(TC.menuMessage.transmis(agent.prenom), t, MESSAGE_MAX) });
            router.push("/clone");
          }
        : undefined;
    const textes = { ...TC.menuMessage, ...(transmettre ? { transmettre: TC.menuMessage.transmettreA(profil.nom) } : {}) };
    const ouvrirIci = (e: Ouverture | React.MouseEvent<Element>) => {
      const z = selAvant.current;
      const selection = z && z.el === e.currentTarget && Date.now() - z.t < 2000 ? z.texte : "";
      ouvrirMenu(e, titre, lignesDuMessage({ texte, selection, document: doc }, { copier, telecharger, transmettre }, textes));
    };
    return {
      onContextMenu: ouvrirIci,
      onPointerDown: (e) => {
        // Le clic droit, ou Ctrl+clic sur Mac : la sélection d'avant est gardée.
        if (e.button === 2 || (e.button === 0 && e.ctrlKey && e.pointerType === "mouse")) {
          let t = "";
          const z = window.getSelection();
          if (z && !z.isCollapsed && e.currentTarget.contains(z.anchorNode) && e.currentTarget.contains(z.focusNode)) t = String(z).trim();
          selAvant.current = { t: Date.now(), el: e.currentTarget, texte: t };
          // Le navigateur ne remplace pas la sélection par le mot cliqué (la toile).
          e.preventDefault();
          return;
        }
        appui(e, ouvrirIci);
      },
    };
  }
  const codes = codesDuPlateau(pieces);
  const acceptees = depot.photos.filter((p, i) => !depot.codes[i] && !p.panne);
  const rendre = useCallback((l: readonly { src?: string }[]) => {
    for (const p of l)
      if (p.src && images.current.delete(p.src)) URL.revokeObjectURL(p.src);
  }, []);
  useEffect(() => {
    const l = images.current;
    return () => {
      for (const src of l) URL.revokeObjectURL(src);
      l.clear();
    };
  }, []);

  // Un message ou un document choisi dans la recherche (la planche Recherche, `versConv`) : sa bulle ressort une fois la
  // conversation posée. La recherche ne cherche que la dernière page lue ici, la bulle y est donc ; sinon, rien ne ressort.
  // La cible est gardée dans l'état (un numéro de plus à chaque choix) : un effet démonté puis remonté la reprend.
  const [vise, setVise] = useState<{ id: string; n: number } | null>(null);
  // La saisie ne prend sa hauteur qu'à la frappe (fil.tsx) : un texte posé d'un coup la lui donne ici, une fois rendu,
  // pour que tout ce qui partira se lise avant l'envoi.
  const ajusterSaisie = () =>
    requestAnimationFrame(() => {
      const z = zone.current;
      if (!z) return;
      z.style.height = "auto";
      z.style.height = `${Math.min(z.scrollHeight, 200)}px`;
      z.focus({ preventScroll: true });
      z.setSelectionRange(z.value.length, z.value.length);
    });
  // La réponse d'un agent remise au clone (menuDe, `remise`) : elle arrive dans la saisie, avant ce qui y était déjà écrit,
  // et la saisie prend le focus. Seule la conversation du clone la reçoit.
  useCible(agent ? "transmis-ailleurs" : ECRAN_TRANSMIS, (t) => {
    transmisRecu.current = true;
    // Jamais plus que la saisie ne porte (comptée comme à l'envoi, clone-menu.ts) : ce qui y était déjà cède la place qui manque.
    setSaisie((avant) => ({ ...composer({ texte: t, transmis: [t] }, avant, MESSAGE_MAX), vides: [] }));
    ajusterSaisie();
  });
  // Le début d'une demande, choisi sur la fiche de cet agent (« Ce qu'il sait faire ») : un titre de MEGGA, jamais un contenu
  // lu, que le titulaire complète. Il se pose dans une saisie vide ou à la place d'une demande restée telle quelle ; un
  // message en cours, même encore gardé dans l'onglet, reste seul, et l'écran le dit.
  useCible(ecranDemande(agent?.id ?? PREMIER), (t) => {
    let encours = saisie.texte;
    if (!encours && !charge && saisieGardee) {
      try {
        encours = sessionStorage.getItem(saisieGardee) ?? "";
      } catch {
        // le stockage refusé : aucun brouillon gardé
      }
    }
    if (encours.trim() && !demandeIntacte(encours)) setErreur(TSF.brouillon);
    else {
      setErreur((e) => (e === TSF.brouillon ? null : e));
      setSaisie({ ...SAISIE_VIDE, texte: t });
    }
    ajusterSaisie();
  });
  useCible(agent ? "conversation-agent" : "conversation", (id) => setVise((v) => ({ id, n: (v?.n ?? 0) + 1 })));
  useEffect(() => {
    if (!vise) return;
    return eclater(() => defile.current?.querySelector<HTMLElement>(`[data-cible="${CSS.escape(vise.id)}"]`) ?? null, 140, undefined, 100);
  }, [vise]);

  const lectureEtats = useRef<Promise<Map<string, string> | null>>(null);
  const relireEtats = useCallback(() => {
    const lecture = lireEtats().then((e) => {
      if (e) setEtats(e);
      if (lectureEtats.current === lecture) lectureEtats.current = null;
      return e;
    });
    lectureEtats.current = lecture;
    return lecture;
  }, []);
  // Connecté au système de l'agence, une image jointe est une photo d'annonce ; sinon, et pour tout document, une pièce.
  const agenceDans = (e: Map<string, string> | null) => e && e.get(SERVICE_AGENCE) === "actif";
  const photosAgence = agenceDans(etats);
  const tri = useTri(
    photosAgence,
    async () => agenceDans(await (lectureEtats.current ?? relireEtats())),
    (tous, enPhotos) => {
      const photos = enPhotos ? tous.filter(estImage) : [];
      if (photos.length) depot.joindre(photos);
      const nouvelles = tous.filter((f) => !photos.includes(f)).map(choisie);
      for (const p of nouvelles) if (p.src) images.current.add(p.src);
      setPieces((avant) => [...avant, ...nouvelles]);
    },
  );

  /** Une routine tranchée : sa carte relue remplace l'ancienne, où qu'elle soit dans le fil. */
  const remplacerRoutine = useCallback((c: Routine) => {
    setEchanges((l) =>
      l.map((x) => (x.routines?.some((r) => r.genre === "routine" && r.id === c.id) ? { ...x, routines: x.routines.map((r) => (r.genre === "routine" && r.id === c.id ? c : r)) } : x)),
    );
  }, []);

  useEffect(() => {
    // Le retour de l'écran de connexion lu une fois : l'adresse redevient celle de la conversation.
    // L'adresse nettoyée sans naviguer, comme dans Applications : l'écran monté reste le seul.
    if (retour) window.history.replaceState(null, "", "/clone");
  }, [retour]);

  const charger = useCallback(() => {
    void relireEtats();
    void lirePage().then((page) => {
      // Un message déjà envoyé pendant le chargement (identifiant local) reste à la suite de l'historique.
      if (page) {
        plusAncien.current = page.premier;
        setEchanges((e) => [...page.l, ...e.filter((x) => typeof x.id === "string")]);
        setPlusAnciens(page.plein);
        // Le retour d'une connexion se dit sur sa carte. Partie de la carte d'un agent, elle revient ici, chez le clone, où
        // cette carte n'est pas : un refus ou un échec se dit alors sous la conversation, plutôt que nulle part.
        if (retourCarte && !page.l.some((x) => x.cartes?.some((c) => c.service === retourCarte.service)))
          setErreur(retourCarte.retour === "refuse" ? TC.outilRefuse : TC.erreurGenerale);
      }
      setIllisible(!page);
      setCharge(true);
      // Le message en cours avant une session expirée ou un rechargement revient au champ. La clé reste : l'effet qui suit la
      // réécrit dès que la conversation est chargée (un retour sur la conversation la relit sans la perdre).
      try {
        const garde = saisieGardee ? sessionStorage.getItem(saisieGardee) : null;
        // Un texte remis par un agent arrivé avant lui : le brouillon gardé le suit, dans la borne de la saisie. Sa liste
        // revient avec lui.
        if (garde) {
          const gardes = lireGardes(transmisGardes ? sessionStorage.getItem(transmisGardes) : null);
          setSaisie((s) => ({ ...s, ...reprendre(s, { texte: garde, transmis: gardes }, transmisRecu.current, MESSAGE_MAX) }));
        }
      } catch {
        // le stockage refusé : rien à reprendre
      }
    });
  }, [lirePage, relireEtats, saisieGardee, transmisGardes, retourCarte]);

  useEffect(() => {
    charger();
    if (window.matchMedia?.("(pointer: fine)").matches) zone.current?.focus();
  }, [charger]);

  // Le message en cours se garde dans l'onglet à mesure qu'il s'écrit : une session expirée (vue par n'importe quel appel)
  // ou un rechargement ne le perd pas.
  useEffect(() => {
    if (!charge || !saisieGardee || !transmisGardes) return;
    try {
      // La liste d'abord : un texte n'est jamais gardé sans ce qui y a été transmis.
      if (saisie.texte && saisie.transmis.length) sessionStorage.setItem(transmisGardes, JSON.stringify(saisie.transmis));
      else sessionStorage.removeItem(transmisGardes);
      if (saisie.texte) sessionStorage.setItem(saisieGardee, saisie.texte);
      else sessionStorage.removeItem(saisieGardee);
    } catch {
      // le stockage refusé : le texte reste au moins dans le champ
    }
  }, [saisie, charge, saisieGardee, transmisGardes]);

  // Une question qui se ferme gagne une ligne : le bas de la conversation la suit.
  const questionsFermees = echanges.reduce((n, x) => n + (x.choix?.filter((c) => c.etat !== "attend").length ?? 0), 0);
  useLayoutEffect(() => {
    const d = defile.current;
    if (hauteurAvant.current !== null && d) {
      d.scrollTop += d.scrollHeight - hauteurAvant.current;
      hauteurAvant.current = null;
      return;
    }
    fond.current?.scrollIntoView({ block: "end" });
  }, [echanges.length, attend, suite, questionsFermees]);

  // Pendant que le clone répond, ce qu'il attend d'un agent ; plus rien n'est lu dès que la réponse est là.
  const suivie = attend && voie === VOIE_CLONE && peutConfier(agents);
  useEffect(() => {
    if (!suivie) return;
    return suivreConfiee(() => lireConfiee(envoye.current), setConfiee);
  }, [suivie]);
  // L'agent absent de la liste chargée : les trois points restent.
  const executant = attend && confiee ? agentConfie(confiee.confiee, agents) : undefined;
  // La ligne qui remplace les points, et celles d'avant quand la liste des agents arrive : le bas reste au bas.
  const ligneVue = executant && confiee ? `${confiee.confiee.agent} ${confiee.confiee.objet ?? ""}` : "";
  useLayoutEffect(() => {
    if (auBas.current && hauteurAvant.current === null) fond.current?.scrollIntoView({ block: "end" });
  }, [ligneVue, agents, souciArret]);

  /** Une ligne ouverte ou refermée change la hauteur sans défilement : le fil est-il encore au bas ? Mesuré une fois rendue. */
  const remesurer = () =>
    requestAnimationFrame(() => {
      if (defile.current) auBas.current = estAuBas(defile.current);
    });

  /** Arrêter, sans confirmation (rien n'est supprimé ni payé). Une demande arrêtée n'a pas de réponse : sa carte le dit. */
  async function arreter(tache: string) {
    setArret(tache);
    setSouciArret(null);
    const tour = envois.current;
    const r = await poster("/api/clone/taches", { tache });
    if (r.ok || tour !== envois.current) return;
    setArret(null);
    setSouciArret(typeof r.corps.erreur === "string" ? r.corps.erreur : TC.erreurGenerale);
  }

  const remonter = useCallback(async () => {
    // D'où remonter : le plus ancien échange lu à la porte, même s'il n'est pas montré.
    const depuis = plusAncien.current ?? echanges[0]?.id;
    if (!depuis || remonte.current) return;
    remonte.current = true;
    const page = await lirePage(depuis);
    remonte.current = false;
    // L'erreur d'un message en attente de réponse reste ; une autre s'efface après une remontée réussie.
    if (!page) return setErreur((e) => e ?? TC.erreurGenerale);
    setErreur((e) => (e === TC.sansReponse ? e : null));
    setPlusAnciens(page.plein);
    if (page.premier !== null) plusAncien.current = page.premier;
    const l = page.l;
    if (!l.length) return;
    hauteurAvant.current = defile.current?.scrollHeight ?? null;
    setEchanges((e) => [...l, ...e]);
  }, [echanges, lirePage]);

  /**
   * Les envois en attente retrouvés dans la page relue : leurs bulles locales s'en vont à la fusion, et leurs pièces sont rendues.
   * Les autres restent visibles (un message jamais arrivé ne disparaît pas en silence).
   */
  function retrouver(l: readonly Echange[]): Map<string, number> {
    const retrouves = envoisRetrouves(enAttente.current, l);
    for (const id of retrouves.keys()) {
      rendre(enAttente.current.get(id)?.pieces ?? []);
      enAttente.current.delete(id);
      fichiers.current.delete(id);
    }
    return retrouves;
  }

  /**
   * La conversation relue à la porte, qui fait foi, et fusionnée à ce qui est à l'écran : les messages d'après le plus
   * grand identifiant connu à l'envoi. Si la demande envoyée y est (reconnue à son texte, à son nombre de pièces et à ses photos), ils
   * remplacent les bulles locales (rien de l'historique remonté ne se perd) ; sinon, la bulle reste. Vrai si une réponse du
   * clone la suit.
   */
  async function fusionner(e: MessageParti): Promise<{ trouve: boolean; repondu: boolean }> {
    const l = (await lirePage())?.l;
    if (!l) return { trouve: false, repondu: false };
    const retrouves = retrouver(l);
    const { connu } = e;
    const nouveaux = l.filter((x) => typeof x.id === "number" && x.id > connu);
    // Des cartes arrivées par la relecture : leur état, relu (une connexion perdue pendant le tour, par exemple).
    if (nouveaux.some((x) => x.cartes?.length)) void relireEtats();
    const demande = nouveaux.findLastIndex((x) => x.auteur === "titulaire" && estLeMessage(x, e));
    if (demande < 0 && !retrouves.size) return { trouve: false, repondu: false };
    // Une question d'avant, fermée par ce message : sa carte relue avec eux.
    const questions = l.filter((x) => typeof x.id === "number" && x.id <= connu && x.choix?.length);
    // Chaque message de la porte une seule fois, dans l'ordre ; puis les bulles locales encore en attente.
    setEchanges((vues) => fusionnerBulles(vues, [...questions, ...nouveaux], retrouves));
    if (demande < 0) return { trouve: false, repondu: false };
    return { trouve: true, repondu: nouveaux.slice(demande).some((x) => x.auteur === "clone") };
  }

  /** Après une réponse qui tarde : la porte est relue toutes les 20 secondes, 2 minutes au plus, jusqu'à la réponse. */
  function guetter(e: MessageParti, tour: number, reste = 6) {
    if (reste <= 0) return;
    setTimeout(() => {
      // Un nouveau message est parti : on ne guette plus l'ancien (sa réponse viendra avec la relecture du nouveau).
      if (tour !== envois.current) return;
      void fusionner(e).then(({ repondu }) => {
        if (tour !== envois.current) return;
        if (repondu) {
          setErreur((avant) => (avant === TC.sansReponse ? null : avant));
          signalerReponse();
        } else guetter(e, tour, reste - 1);
      });
    }, 20_000);
  }

  /** Le plus grand identifiant de la porte à l'écran : ce qui vient après est neuf. */
  const dernierConnu = () => Math.max(0, ...echanges.map((x) => (typeof x.id === "number" ? x.id : 0)));

  /**
   * La suite d'une demande après un choix : relue à la porte jusqu'à ce qu'une réponse du clone arrive, deux minutes au plus.
   * Un message envoyé entre-temps prend le relais : sa propre relecture la rapporte ; refusé, l'attente reprend (envoyer). La
   * relecture d'après l'envoi a pu échouer : l'échange de la question elle-même n'est pas sa suite, et la fusion retire les
   * bulles locales, sans quoi la question serait à l'écran deux fois.
   */
  function guetterSuite(attendue: { connu: number; carte: CarteChoix }, tour: number, n = 0) {
    if (n >= RELIRE_SUITE_MS.length) {
      suiteDe.current = null;
      setSuite(false);
      setAnnonce("");
      setErreur((e) => e ?? TC.sansReponse);
      return;
    }
    setTimeout(() => {
      if (tour !== envois.current) return;
      void lirePage().then((page) => {
        if (tour !== envois.current) return;
        const l = page?.l ?? [];
        const neuves = suiteDuChoix(l, attendue.carte, attendue.connu);
        if (!neuves.length) return guetterSuite(attendue, tour, n + 1);
        suiteDe.current = null;
        setSuite(false);
        const retrouves = retrouver(l);
        setEchanges((e) => fusionnerBulles(e, l, retrouves));
        incertain.current = false; // tout est relu : un échec suivant peut de nouveau se lire à la porte
        setAnnonce(neuves.flatMap((x) => [x.texte, ...annonceDesChoix(x.choix ?? [])]).filter(Boolean).join("\n"));
        if (neuves.some((x) => x.cartes?.length)) void relireEtats();
        signalerReponse();
      });
    }, RELIRE_SUITE_MS[n]);
  }

  /** Une question répondue ou fermée : sa carte remplacée, où qu'elle soit dans le fil. */
  const remplacerQuestion = (c: CarteChoix) =>
    setEchanges((l) => l.map((x) => (x.choix?.some((q) => memeQuestion(q, c)) ? { ...x, choix: x.choix.map((q) => (memeQuestion(q, c) ? c : q)) } : x)));

  /**
   * L'option choisie, envoyée. Un refus ou une panne : la question est relue à la porte, qui fait foi (répondue sur un autre
   * appareil, ou un choix arrivé dont la réponse s'est perdue) ; toujours ouverte, le souci se dit sur sa carte.
   */
  async function choisir(carte: CarteChoix, option: number): Promise<string | null> {
    const connu = dernierConnu();
    const tour = envois.current;
    const r = await poster("/api/clone/taches/choisir", { tache: carte.tache, rang: carte.rang, option });
    let etat: CarteChoix = { ...carte, etat: "choisie", choisie: option };
    if (!r.ok) {
      const relue = (await lirePage())?.l.flatMap((x) => x.choix ?? []).find((q) => memeQuestion(q, carte));
      if (relue && relue.etat !== "attend") etat = relue;
      else if (r.corps.close === true) etat = { ...carte, etat: "close" };
      else return typeof r.corps.erreur === "string" ? r.corps.erreur : TC.erreurGenerale;
    }
    remplacerQuestion(etat);
    if (etat.etat !== "choisie" || tour !== envois.current) return null;
    setErreur(null);
    suiteDe.current = { connu, carte };
    setSuite(true);
    setAnnonce(agent ? TC.agents.ecrit(agent.prenom) : TC.enAttente);
    guetterSuite(suiteDe.current, tour);
    return null;
  }

  /**
   * Un message à la porte : celui du champ et les pièces du plateau qui n'ont pas de refus (la toile : celles en erreur
   * restent de côté), ou un message parti hors ligne, renvoyé (Réessayer) avec ses pièces.
   */
  async function envoyer(renvoi?: Envoi) {
    const t = (renvoi?.t ?? texte).trim();
    const jointes = renvoi?.pieces ?? pieces.filter((_, i) => !codes[i]);
    // Une photo encore en route retient le message : il ne porte que des photos déjà déposées. Un fichier pas encore trié aussi.
    if (!charge || attend || synchro || (!renvoi && (depot.enCours || tri.attend))) return;
    if (!t && !jointes.length && !(renvoi ? renvoi.photos.length : depot.photos.some((p) => p.vue))) return;
    const photos = renvoi?.photos ?? depot.prendre();
    const idsPhotos = photos.flatMap((p) => p.vue?.id ?? []);
    // Les textes d'agents posés dans ce message depuis que le champ était vide, retouchés ou non.
    const transmis = renvoi?.transmis ?? saisie.transmis;
    // Ce que le message en déclare à la porte, dans ses bornes.
    const declares = aDeclarer(transmis, t);
    // Tout ce qui est à l'écran porte l'identifiant de la porte (relu après chaque réponse) : les messages d'après sont neufs.
    const connu = dernierConnu();
    const tour = ++envois.current;
    const local = `local-${tour}`;
    // La suite d'un choix, attendue jusqu'ici : ce message prend le relais. S'il n'est pas parti, l'attente reprend.
    setSuite(false);
    const reprendreSuite = () => {
      if (suiteDe.current === null) return;
      setSuite(true);
      guetterSuite(suiteDe.current, tour);
    };
    if (renvoi === undefined) {
      // Le message part avec sa liste : la saisie repart de rien.
      setSaisie(SAISIE_VIDE);
      // Les pièces refusées restent de côté (la toile) : le plateau se vide, leurs images sont rendues.
      rendre(pieces.filter((_, i) => codes[i]));
      setPieces([]);
      if (zone.current) {
        zone.current.style.height = "auto";
        // Le bouton d'envoi part avec le texte : s'il avait le focus, il revient au champ, pas au début de la page.
        zone.current.focus();
      }
    }
    setErreur(null);
    const vues = jointes.map((p): PieceVue => ({ nom: p.nom, taille: p.taille, type: "", ...(p.src ? { src: p.src } : {}) }));
    setEchanges((e) => [...e, { id: local, auteur: "titulaire", texte: t, le: new Date().toISOString(), ...(vues.length ? { pieces: vues } : {}), ...(photos.length ? { photos: photos.flatMap((p) => p.vue ?? []) } : {}), ...(transmis.length ? { transmis } : {}) }]);
    if (jointes.length || photos.length) fichiers.current.set(local, { pieces: jointes, photos });
    // Hors ligne, rien ne part : la bulle le dit, avec « Réessayer » (la toile, .non-envoye).
    if (!navigator.onLine) {
      reprendreSuite();
      return setNonEnvoyes((n) => new Set(n).add(local));
    }
    const parti: MessageParti = { t, n: jointes.length, photos: idsPhotos, connu };
    enAttente.current.set(local, { ...parti, pieces: jointes });
    setConfiee(null);
    setArret(null);
    setSouciArret(null);
    envoye.current = instant();
    setAttend(true);
    setAnnonce(agent ? TC.agents.ecrit(agent.prenom) : TC.enAttente);
    let r: Retour;
    if (jointes.length) {
      // Le texte et les pièces dans un formulaire ; la barre de chaque pièce suit l'envoi, puis s'efface.
      const f = new FormData();
      f.set("texte", t);
      // Une fois au plus, la liste en JSON (clone/commun/transmis.ts) ; sans texte transmis, le formulaire d'avant.
      if (declares.length) f.set("transmis", JSON.stringify(declares));
      if (idsPhotos.length) f.set("photos", JSON.stringify(idsPhotos));
      for (const p of jointes) f.append("pieces", p.fichier, nomEnvoye(p.fichier.name));
      setProgres((x) => ({ ...x, [local]: 0 }));
      r = await posterFormulaire(voie, f, (v) => setProgres((x) => ({ ...x, [local]: v })));
      setProgres((x) => Object.fromEntries(Object.entries(x).filter(([k]) => k !== local)));
    } else r = await posterTexte(voie, t, declares, idsPhotos);
    const corps = r?.corps ?? null;
    // Un texte vide (des pièces seules) ne revient pas au champ : ce qui y a été tapé depuis reste tel quel. Le texte revient
    // avec ce qu'il portait de transmis : renvoyé, il le déclare encore.
    const rendreTexte = () => setSaisie((avant) => (t ? { ...composer({ texte: t, transmis }, avant), vides: [] } : avant));
    // La session expirée (la fenêtre le dit) : rien n'est parti ; le texte revient au champ, sans écraser ce qui a été tapé
    // depuis, et se garde jusqu'au retour. Le réseau tombé en route n'est pas « Non envoyé » : la porte a pu recevoir le
    // message, la suite le relit (plus bas).
    if (r?.status === 401) {
      setAttend(false);
      setAnnonce("");
      enAttente.current.delete(local);
      fichiers.current.delete(local);
      setEchanges((e) => e.filter((x) => x.id !== local));
      rendreTexte();
      // Les pièces reviennent au plateau, devant celles choisies depuis (elles vivent le temps de l'onglet).
      if (jointes.length) setPieces((avant) => [...jointes, ...avant]);
      depot.rendre(photos);
      // Gardé tout de suite : la conversation peut être cachée (un autre écran ouvert), et son effet ne tourne plus.
      try {
        if (t && saisieGardee && transmisGardes && !sessionStorage.getItem(saisieGardee)) {
          if (transmis.length) sessionStorage.setItem(transmisGardes, JSON.stringify(transmis));
          sessionStorage.setItem(saisieGardee, t);
        }
      } catch {
        // le texte reste au moins dans le champ
      }
      return;
    }
    // Un refus clair (texte refusé, pièce refusée, trop de messages) : rien n'est parti. La bulle s'efface, le texte revient au
    // champ et les pièces au plateau ; la pièce que le refus nomme porte son code, et le dit à sa place. Un refus des pièces
    // (son code) en est un, quel que soit son statut : le moteur n'en garde rien (clone/commun/pieces.ts).
    // Pour un agent, introuvable (404, supprimé ailleurs) ou indisponible (409, son métier retiré du catalogue) en sont aussi :
    // la porte n'a rien gardé. La liste des agents est relue, et l'écran dit s'il n'est plus là.
    // Des photos effacées depuis leur dépôt : rien n'est gardé non plus, et elles se déposent de nouveau d'elles-mêmes.
    const perdues = corps?.code === PHOTOS_PERDUES;
    const agentRefuse = !perdues && !!agent && !!r && (r.status === 404 || r.status === 409);
    if (agentRefuse) void relireAgents();
    if (r && (r.status === 400 || r.status === 413 || r.status === 429 || agentRefuse || perdues || estCodePiece(corps?.code))) {
      setAttend(false);
      setAnnonce("");
      reprendreSuite();
      setEchanges((e) => e.filter((x) => x.id !== local));
      enAttente.current.delete(local);
      fichiers.current.delete(local);
      rendreTexte();
      const code = estCodePiece(corps?.code) ? corps.code : null;
      const rang = code && Number.isInteger(corps?.piece) && (corps?.piece as number) < jointes.length ? (corps?.piece as number) : -1;
      if (jointes.length) setPieces((avant) => [...jointes.map((p, i) => (i === rang ? { ...p, code } : p)), ...avant]);
      depot.rendre(photos, perdues);
      return setErreur(rang >= 0 ? null : (corps?.erreur ?? TC.erreurGenerale));
    }
    suiteDe.current = null;
    if (r?.ok) {
      // Le tour est fini (une réponse vide aussi : seules des actions) ; puis les identifiants de la porte, avant le suivant.
      setAttend(false);
      const confiees = voie === VOIE_CLONE ? cartesConfiees(corps?.cartes) : [];
      const cartes = cartesConnexion(corps?.cartes);
      const routines = cartesRoutine(corps?.cartes);
      const choix = cartesChoix(corps?.cartes);
      setAnnonce([...annonceDesConfiees(confiees, profil.nom, agents), corps?.reponse ?? "", ...annonceDesChoix(choix)].filter(Boolean).join("\n"));
      if (corps?.reponse || confiees.length || cartes.length || routines.length || choix.length) {
        setEchanges((e) => [...e, { id: `${local}-r`, auteur: "clone", texte: corps?.reponse ?? "", le: new Date().toISOString(), confiees, cartes, routines, choix }]);
        signalerReponse();
      }
      // Une application proposée : son état, avant qu'on n'y touche.
      if (cartes.length) void relireEtats();
      // Le clone attend désormais (crédits épuisés, plafond, essai fini) : l'écran se relit, avec l'avis et sans saisie.
      if (corps?.attente) router.refresh();
      fichiers.current.delete(local);
      setSynchro(true);
      // Relecture manquée : des bulles gardent un identifiant local, et un échec suivant ne pourra rien en déduire.
      incertain.current = !(await fusionner(parti)).trouve;
      setSynchro(false);
      return;
    }
    // Sinon (délai, panne), la porte a pu traiter le message : on relit la conversation, qui fait foi, plutôt que d'inviter à
    // le renvoyer. La bulle reste tant que la porte n'a pas enregistré la demande, et l'erreur tant qu'aucune réponse ne la
    // suit ; puis la porte est guettée. Après une relecture manquée, rien n'est déduit : la bulle reste, avec l'erreur. Ses
    // pièces ne se renvoient pas (la porte a pu les recevoir) : leurs fichiers ne sont plus gardés.
    fichiers.current.delete(local);
    const repondu = !incertain.current && (await fusionner(parti)).repondu;
    setAttend(false);
    setAnnonce("");
    if (repondu) signalerReponse();
    else {
      setErreur(TC.sansReponse);
      if (!incertain.current) guetter(parti, tour);
    }
  }

  // Les intitulés de jour, comme la toile les pose (`.jour`) : un avant le premier message, puis à chaque changement de
  // journée, dans le fuseau du titulaire. Recalculés à chaque rendu, donc à chaque message ; une fenêtre laissée ouverte
  // et inactive garde « Aujourd'hui » jusqu'au rendu suivant, faute d'un minuteur qui ne servirait qu'à cela.
  const jours = joursDuFil(echanges, fuseau);

  return (
    <Interlocuteur.Provider value={agent ?? null}>
      <p className="sr-only" aria-live="polite">{executant && confiee ? TC.confiee.enCours(profil.nom, executant.prenom, confiee.confiee.objet) : annonce}</p>
      <div
        ref={defile}
        className={FIL}
        onScroll={(e) => {
          auBas.current = estAuBas(e.currentTarget);
        }}
      >
        <div className={COLONNE}>
          {plusAnciens && (
            <button type="button" onClick={() => void remonter()} className="self-center rounded-[10px] px-3 py-1 text-[12.5px] font-medium text-c-texte-3 hover:bg-c-carte hover:text-c-texte">
              {TC.plusAnciens}
            </button>
          )}
          {illisible && (
            <Panne
              texte={TC.conversationIndisponible}
              reessayer={() => {
                setIllisible(false);
                charger();
              }}
            />
          )}
          {echanges.map((m, i) => (
            <Fragment key={m.cle ?? m.id}>
              {jours[i] && <span className="self-center text-[12px] font-medium text-c-texte-3">{jours[i]}</span>}
              {m.auteur === "titulaire" ? (
              <>
                {/* Comme la toile : chaque pièce dans sa bulle, puis celle du texte. */}
                {m.pieces?.map((p, n) => (
                  <MessageMoi key={n} cible={typeof m.id === "number" ? cibleDocument(m.id, n) : undefined} menu={menuDe(TC.menuMessage.votre, "", p)} pieces={<PieceMessage piece={p} envoi={progres[String(m.id)]} ouvrir={() => setApercu({ piece: p, ouvert: true })} />}>
                    {null}
                  </MessageMoi>
                ))}
                {/* Les photos d'une annonce : une seule bulle pour toutes. La cible du message est celle de son texte, sinon la leur. */}
                {!!m.photos?.length && (
                  <MessageMoi
                    photos
                    cible={typeof m.id === "number" && !m.texte.trim() ? cibleMessage(m.id) : undefined}
                    pieces={
                      m.photos.length > 1 ? (
                        <GroupePhotos photos={m.photos.map(vueLocale)} ouvrir={(rang) => setEntieres({ photos: m.photos!.map(vueLocale), rang })} />
                      ) : (
                        <PhotoSeule photo={vueLocale(m.photos[0])} proportion={m.photos[0].largeur / m.photos[0].hauteur} ouvrir={() => setEntieres({ photos: m.photos!.map(vueLocale), rang: 0 })} />
                      )
                    }
                  >
                    {null}
                  </MessageMoi>
                )}
                {(m.texte.trim() || !(m.pieces?.length || m.photos?.length)) && (
                  <MessageMoi suite={!!m.photos?.length} cible={typeof m.id === "number" ? cibleMessage(m.id) : undefined} menu={menuDe(TC.menuMessage.votre, m.texte)}>
                    {m.texte}
                  </MessageMoi>
                )}
                {nonEnvoyes.has(String(m.id)) && (
                  <p className="-mt-1 mb-0 flex items-center justify-end gap-2.5 text-[13px] leading-[18px] font-medium text-c-rouge">
                    {TC.nonEnvoye}
                    {/* Pas pendant un autre envoi : la bulle partirait sans que le message ne parte. */}
                    <button
                      type="button"
                      disabled={!charge || attend || synchro}
                      className="text-c-texte hover:underline disabled:text-eteint-texte disabled:hover:no-underline"
                      onClick={() => {
                        const jointes = fichiers.current.get(String(m.id)) ?? { pieces: [], photos: [] };
                        fichiers.current.delete(String(m.id));
                        setEchanges((e) => e.filter((x) => x.id !== m.id));
                        setNonEnvoyes((n) => {
                          const reste = new Set(n);
                          reste.delete(String(m.id));
                          return reste;
                        });
                        void envoyer({ t: m.texte, ...jointes, transmis: m.transmis ?? [] });
                      }}
                    >
                      {TC.reessayer}
                    </button>
                  </p>
                )}
              </>
            ) : (
              <>
                {m.confiees?.map((c, n) => <LigneConfiee key={n} carte={c} basculee={remesurer} />)}
                {/* Un échange fait seulement de tâches confiées n'a pas de bulle. */}
                {(m.texte.trim() || m.cartes?.length || m.routines?.length || m.choix?.length || !m.confiees?.length) && (
                  <MessageClone
                    visage={i === echanges.length - 1 ? "vit" : undefined}
                    cible={typeof m.id === "number" ? cibleMessage(m.id) : undefined}
                    menu={menuDe(TC.menuMessage.de(agent ? agent.prenom : profil.nom), [m.texte.trim() ? m.texte : "", ...phrasesDesRoutines(m.routines ?? [])].filter(Boolean).join("\n\n"), undefined, true)}
                    cartes={
                      m.cartes?.length || m.routines?.length || m.choix?.length ? (
                        <>
                          {m.cartes?.map((c) => (
                            <CarteApp key={c.service} carte={c} etat={etats?.get(c.service)} relire={async () => void (await relireEtats())} retour={retourCarte?.service === c.service ? retourCarte.retour : null} />
                          ))}
                          {m.routines?.map((c) => c.genre === "routine" && <CarteRoutine key={c.id} carte={c} remplacer={remplacerRoutine} />)}
                          {m.choix?.map((c) => (
                            <CarteQuestion key={`${c.tache}-${c.rang}`} carte={c} occupe={attend || synchro} choisir={(option) => choisir(c, option)} rendreFocus={() => zone.current?.focus({ preventScroll: true })} />
                          ))}
                        </>
                      ) : undefined
                    }
                  >
                    {/* La réponse, puis ce que la toile écrit avec la carte (la borne de la demande, les 20 routines atteintes). */}
                    {[m.texte.trim() ? m.texte : "", ...phrasesDesRoutines(m.routines ?? [])].filter(Boolean).join("\n\n") || null}
                  </MessageClone>
                )}
              </>
            )}
            </Fragment>
          ))}
          {/* Le clone écrit une fois les pièces parties : pendant l'envoi, leur barre suffit. */}
          {attend &&
            !Object.values(progres).some((v) => v < 100) &&
            (executant && confiee ? (
              <ConfieeEnCours confiee={confiee.confiee} agent={executant} occupe={arret === confiee.tache} arreter={() => void arreter(confiee.tache)} rendreFocus={() => zone.current?.focus({ preventScroll: true })} />
            ) : (
              <CloneEcrit />
            ))}
          {suite && !attend && <CloneEcrit />}
          {attend && souciArret && <p role="alert" className="m-0 text-center text-[13px] text-c-texte-2">{souciArret}</p>}
          {erreur && <p role="alert" className="m-0 text-center text-[13px] text-c-texte-2">{erreur}</p>}
          <div ref={fond} />
        </div>
      </div>
      {!cloneAttend && (
        <Saisie
          ref={zone}
          texte={texte}
          ecrire={ecrire}
          envoyer={() => void envoyer()}
          aEnvoyer={aEnvoyerDe(texte, [...codes, ...depot.photos.map((p, i) => depot.codes[i] ?? p.panne)])}
          peutEnvoyer={charge && !attend && !synchro && !depot.enCours && !tri.attend}
          // Le système de l'agence peut avoir été connecté depuis l'ouverture de la conversation.
          avantJoindre={() => {
            if (!photosAgence) void relireEtats();
          }}
          joindre={tri.joindre}
          plateau={
            <PlateauPhotos
              cartes={[
                ...pieces.map((p, i) => ({ k: p.k, nom: p.nom, taille: p.taille, src: p.src, refus: codes[i] ? texteDuRefus(codes[i]) : null })),
                ...depot.photos.flatMap((p, i) => (depot.codes[i] || p.panne ? [{ k: p.k, nom: p.nom, taille: p.taille, src: p.petite, refus: depot.codes[i] ? texteDuRefusPhoto(depot.codes[i]) : TC.nonEnvoye }] : [])),
              ]}
              photos={acceptees.map((p) => ({ k: p.k, petite: p.petite ?? null, ...(p.vue ? {} : { envoi: p.progres }) }))}
              retirerCarte={(k) => {
                if (depot.photos.some((p) => p.k === k)) return depot.retirer(k);
                rendre(pieces.filter((p) => p.k === k));
                setPieces((avant) => avant.filter((p) => p.k !== k));
              }}
              retirer={depot.retirer}
              // Au doigt, le clavier du téléphone s'ouvrirait.
              rendreFocus={(clavier) => (clavier || window.matchMedia?.("(pointer: fine)").matches) && zone.current?.focus({ preventScroll: true })}
              ouvrir={(rang) => {
                // La photo entière est déjà dans ce navigateur : rien n'est redemandé.
                rendreOuvertes();
                const photos = acceptees.map((p): PhotoVue => ({ cle: p.k, petite: p.petite ?? null, entiere: URL.createObjectURL(p.fichier) }));
                ouvertes.current = photos.flatMap((p) => p.entiere ?? []);
                setEntieres({ photos, rang });
              }}
            />
          }
        />
      )}
      {menu}
      {note && (
        <div
          key={note.n}
          role="status"
          className="pointer-events-none absolute bottom-[112px] left-1/2 z-9 rounded-[40px] bg-c-texte px-4 py-[9px] text-[13.5px] leading-[18px] font-medium whitespace-nowrap text-c-fond motion-safe:animate-[note-ctx_1.6s_ease_both] motion-reduce:-translate-x-1/2"
        >
          {note.t}
        </div>
      )}
      <VoirPhotos photos={entieres.photos} rang={entieres.rang} aller={(rang) => setEntieres((v) => ({ ...v, rang }))} />
      <ApercuPiece piece={apercu?.piece ?? null} ouvert={!!apercu?.ouvert} fermer={() => setApercu((a) => a && { ...a, ouvert: false })} />
    </Interlocuteur.Provider>
  );
}
