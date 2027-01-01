"use client";

import { usePathname, useRouter } from "next/navigation";
import { Fragment, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import { useFileAValider } from "@/components/clone/coquille";
import { enteteCompte } from "@/components/clone/compte-onglet";
import { IconeClone } from "@/components/clone/icones";
import { type Ouverture, SANS_MENU_SYSTEME_TEL, useMenuContexte } from "@/components/clone/menu-contexte";
import { useAgents } from "@/components/clone/agents";
import { useProfilClone, VisageClone } from "@/components/clone/mascotte";
import { FenetrePreuve } from "@/components/compte/preuve";
import type { Brouillon } from "@/lib/clone-accueil";
import { eclater, useCible } from "@/lib/clone-cible";
import { PREMIER } from "@/lib/clone-agents";
import { lignesDeCarte } from "@/lib/clone-menu";
import { envoiDe, type EnvoiPhotos, enRoute as envoiEnRoute, memeOrdre } from "@/lib/clone-photos";
import { ligneDePiece } from "@/lib/clone-pieces";
import {
  type Apercu,
  type ApercuModification,
  type Carte,
  causeEnMots,
  estArchive,
  estEtiquette,
  estEvenement,
  estMail,
  estModification,
  estQuestion,
  estReponse,
  estTiers,
  gesteDeCarte,
  groupe,
  heuresRestantes,
  longueurMax,
  plage,
  serviceDe,
  texteCorrigeable,
  titreDeCarte,
  valeurArgument,
} from "@/lib/clone-validation";
import { type Facteurs, PREUVE_MS } from "@/lib/preuve";
import { TSF } from "@/lib/clone-savoir-faire";
import { TC } from "@/lib/textes-clone";
import { lireFuseau, rien } from "../argent-commun";
import { Confirmer, ETEINT, lireJson, OCCUPE, OCCUPE_LIEN, PLEIN, poster, useRelecture } from "../gestes";
import { CarteBrouillon, PreparerBrouillons } from "./brouillons";
import { GrillePhotos, type OrdrePhotos, ordreDe, PiedPhotos } from "./photos";
import { BTN, BTN2, TITRE_A_VALIDER } from "./styles";

// La file « À valider » (lot C4.1, docs/clone-agent/05), selon la planche de la toile : la liste à gauche (le logo de
// l'outil, l'action, le service, « Plus que 3 h » dans ses 12 dernières heures), le détail de la carte choisie à droite
// (l'origine, les champs, le texte de ce qui partira) ; au téléphone, le détail prend la place de la liste, avec un retour.
// Le geste (Envoyer, Inviter...) fait partir l'action ; le texte d'un mail se lit, puis « Modifier » ouvre l'édition ; la croix,
// au coin de la carte, l'écarte au clic (Julien, 01.01.2027 : sans confirmation ni retour), sauf en modification. Des photos pour
// une annonce montrent leur grille (photos.tsx) ; leur envoi continue sans la page, la carte le suit et en retrouve l'état. Un genre
// d'action déjà sûr se valide en lot, jamais pendant qu'une de ses cartes est corrigée ou en route. Le geste et Écarter
// s'appliquent au clic, comme dans la toile (règle de Julien du 26.11.2026 : le bouton poussé est la réponse). Un
// engagement hors du plancher se confirme (la règle garde la confirmation pour ce qui paie ou supprime), comme l'annulation
// d'un envoi. Au plancher (payer, signer, supprimer... : la carte le dit, plancher), le bouton porte le cadenas de la toile
// et la porte attend une preuve d'identité récente, qui tient lieu de confirmation : le clic ouvre la fenêtre de la preuve,
// sur les facteurs lus à l'instant (la clé d'accès ou le code de l'application ; un compte qui n'a ni l'une ni l'autre, un
// code reçu à son courriel, Q6 de l'audit), puis le geste repart seul, avec la session de la porte renouvelée. Comme la
// toile (`prouve`), une preuve donnée dans À valider il y a moins de 10 minutes n'est pas redemandée ; celle d'un autre
// écran ou de la connexion ne compte pas. Toute carte qui vient de prendre la place d'une autre sans clic sur sa ligne
// attend un instant avant d'accepter son geste ou « Écarter » (un clic de trop ne fait rien partir). Un refus de la porte faute de preuve
// ouvre aussi la fenêtre. Une carte partie avec le focus le passe à la ligne de la suivante. À la suite de la liste, les
// brouillons du premier service (Q12 de l'audit, absents de la toile) : une panne de la porte les tait, la file reste. Au
// clic droit, à l'appui long au téléphone, le menu d'une carte (la toile, menuCarte ; décision de Julien du 13.12.2026,
// issue 457) : le geste, Modifier, Écarter, avec les mots et aux conditions de ses boutons ; choisi, il montre la carte et
// passe par son détail, comme un clic sur ses boutons.

/**
 * La dernière preuve donnée dans À valider (la toile, `prouve`, posée par sa seule fenêtre) : pendant 10 minutes, une carte
 * au plancher part au clic sans la redemander.
 */
let preuveIci = 0;
/** Le détail venu à une autre carte sans clic sur sa ligne (un départ) : le temps pendant lequel son geste attend. */
const REMONTEE_MS = 600;
/** Un geste demandé par le menu d'une ligne, que le détail de sa carte fait une fois montré, comme un clic sur son bouton. */
type Demande = { id: number; geste: "valider" | "modifier" | "ecarter"; n: number; t: number };
/** Une demande que le détail n'a pas faite dans ce délai (sa carte partie entre-temps) ne se fait plus. */
const DEMANDE_MS = 2000;
/** D'une lecture à l'autre de l'envoi des photos : le compte avance d'une photo à chaque réponse du service, jamais au temps. */
const SUIVI_MS = 1200;
/** L'heure, lue au geste (jamais au rendu). */
const heure = () => Date.now();

export function EcranAValider({
  initial,
  brouillons: brouillonsInitiaux = null,
  facteurs = { cle: false, code: false },
  cloneAttend = false,
  comptes = [],
}: {
  initial: Carte[];
  brouillons?: Brouillon[] | null;
  facteurs?: Facteurs;
  /** Le clone attend (lot 3 de l'audit, 3.5) : rien ne part, « Valider » et « Tout valider » sont éteints. */
  cloneAttend?: boolean;
  /** Les comptes directs branchés (gmail, google_agenda...) : le service d'un mail ou d'un événement. */
  comptes?: readonly string[];
}) {
  const router = useRouter();
  // Le clone qui attend, revenu des Réglages (des crédits achetés, l'usage allumé) : la page se relit, « Valider » se rallume.
  const chemin = usePathname();
  const dernier = useRef(chemin);
  useEffect(() => {
    if (dernier.current === chemin) return;
    dernier.current = chemin;
    if (cloneAttend && chemin === "/clone/a-valider") router.refresh();
  }, [chemin, cloneAttend, router]);
  const [lue, relire] = useFileAValider(initial);
  // Où en est l'envoi des photos de chaque carte, lu pendant qu'il avance ; une file relue depuis le dit mieux.
  const [suivis, setSuivis] = useState<{ de: Carte[]; envois: Map<number, EnvoiPhotos> }>({ de: lue, envois: new Map() });
  if (suivis.de !== lue) setSuivis({ de: lue, envois: new Map() });
  const liste = useMemo(
    () => (suivis.envois.size ? lue.map((c) => (c.photos && suivis.envois.has(c.id) ? { ...c, photos: { ...c.photos, envoi: suivis.envois.get(c.id)! } } : c)) : lue),
    [lue, suivis],
  );
  const [brouillons, setBrouillons] = useState<Brouillon[] | null>(brouillonsInitiaux);
  // La carte choisie (la toile, `choisi`). Au téléphone, le détail ouvert (`ouvert`) prend la place de la liste ; il se
  // referme quand sa carte part.
  const [choisi, setChoisi] = useState<number | null>(initial[0]?.id ?? null);
  const [ouvert, setOuvert] = useState(false);
  // Partie, la carte choisie laisse sa place à celle qui la suivait dans la liste d'avant et qui reste (sinon la dernière
  // d'avant elle) ; la remplaçante est fixée aussitôt, une relecture ne la change plus. Au téléphone, le détail se referme.
  const [avant, setAvant] = useState(liste);
  if (avant !== liste) {
    setAvant(liste);
    if (liste.length && (choisi === null || !liste.some((c) => c.id === choisi))) {
      const reste = (x: Carte) => liste.some((c) => c.id === x.id);
      const i = avant.findIndex((c) => c.id === choisi);
      const suivante = avant.slice(i + 1).find(reste) ?? avant.slice(0, Math.max(i, 0)).reverse().find(reste) ?? liste[0];
      setChoisi(suivante?.id ?? null);
      setOuvert(false);
    }
  }
  const courant = liste.find((c) => c.id === choisi) ?? liste[0] ?? null;
  const detailOuvert = ouvert && courant !== null && courant.id === choisi;
  // Les cartes dont le détail a été montré : le lot ne part qu'avec des cartes toutes vues (la route le promet).
  const [montrees, setMontrees] = useState<Set<number>>(new Set());
  const voir = useCallback((id: number) => setMontrees((s) => basculer(s, id, true)), []);
  // Les textes corrigés, gardés par carte jusqu'à « Annuler » ou au départ de la carte, même quand une autre est choisie :
  // une correction en cours retient le lot (elle ne serait pas envoyée).
  const [editions, setEditions] = useState<Map<number, string>>(new Map());
  const editer = useCallback((id: number, t: string | null) => {
    setEditions((m) => {
      if (t === null ? !m.has(id) : m.get(id) === t) return m;
      const n = new Map(m);
      if (t === null) n.delete(id);
      else n.set(id, t);
      return n;
    });
  }, []);
  const corrigees = new Set(
    liste.filter((c) => texteCorrigeable(c.apercu) !== null && editions.has(c.id) && editions.get(c.id) !== texteCorrigeable(c.apercu)).map((c) => c.id),
  );
  // L'ordre des photos en modification, gardé de même.
  const [ordres, setOrdres] = useState<Map<number, OrdrePhotos>>(new Map());
  const ordonner = useCallback((id: number, o: OrdrePhotos | null) => {
    setOrdres((m) => {
      if (o === null && !m.has(id)) return m;
      const n = new Map(m);
      if (o === null) n.delete(id);
      else n.set(id, o);
      return n;
    });
  }, []);
  const maintenant = useMinute();
  // Le lot en route : ses boutons attendent la réponse de la porte.
  const [lotEnRoute, setLotEnRoute] = useState<string | null>(null);
  const [note, setNote] = useState<string | null>(null);
  // Un mail validé, dans sa fenêtre d'annulation (lot C4.2) : sa ligne du journal, pour l'annuler d'ici.
  const [envoi, setEnvoi] = useState<{ id: number; part: number } | null>(null);
  // L'envoi visé, gardé à l'ouverture de la confirmation : la fenêtre peut se refermer pendant qu'elle est ouverte.
  const [annuler, setAnnuler] = useState<number | null>(null);
  // Le mail parti (sa fenêtre passée) : plus rien à annuler d'ici, la note s'efface.
  useEffect(() => {
    if (!envoi) return;
    const t = setTimeout(() => {
      setEnvoi(null);
      setNote((n) => (n === TC.envoiEnCours ? null : n));
    }, Math.max(0, envoi.part - Date.now()) + 1000);
    return () => clearTimeout(t);
  }, [envoi]);
  // Les cartes dont le geste est en route : leur lot les attend ; et un mail en route fait attendre l'annulation d'un envoi
  // (sa réponse peut ouvrir une nouvelle fenêtre : l'annulation viserait l'envoi d'avant). Les mails à part, suivis jusqu'à
  // leur réponse : une relecture venue entre-temps peut ôter la carte de la liste sans que son geste soit fini.
  const [enRoute, setEnRoute] = useState<Set<number>>(new Set());
  const [mailsEnRoute, setMailsEnRoute] = useState<Set<number>>(new Set());
  const relireBrouillons = useRelecture<Brouillon[]>("/api/clone/brouillons", setBrouillons);
  const occuper = useCallback((id: number, oui: boolean, mail: boolean) => {
    setEnRoute((s) => basculer(s, id, oui));
    setMailsEnRoute((s) => basculer(s, id, oui && mail));
  }, []);
  const mailEnRoute = mailsEnRoute.size > 0;
  // Les photos en route chez le service : leur avancement, relu tant qu'il dure. Une autre carte s'ouvre pendant ce temps. Fini,
  // la carte quitte la file et la note le dit ; arrêté, la file relue apporte aussi sa nouvelle échéance.
  const aSuivre = liste.filter((c) => envoiEnRoute(c.photos)).map((c) => c.id).join(",");
  const file = useRef(liste);
  useEffect(() => {
    file.current = liste;
  });
  useEffect(() => {
    if (!aSuivre) return;
    let vivant = true;
    let minuterie: ReturnType<typeof setTimeout> | undefined;
    const tour = async () => {
      for (const id of document.hidden ? [] : aSuivre.split(",").map(Number)) {
        const r = await fetch(`/api/clone/a-valider/${id}/photos`, { cache: "no-store", headers: enteteCompte() }).catch(() => null);
        const envoi = r?.ok ? envoiDe(((await r.json().catch(() => null)) as { envoi?: unknown } | null)?.envoi) : null;
        if (!vivant) return;
        if (envoi?.etat === "en_route") setSuivis((s) => ({ ...s, envois: new Map(s.envois).set(id, envoi) }));
        else if (envoi || r?.status === 404) {
          const photos = file.current.find((c) => c.id === id)?.photos;
          if (envoi?.etat === "ajoutees" && photos) setNote(TC.photos.ajoutees(envoi.total, photos.reference));
          await relire();
          if (!vivant) return;
        }
      }
      minuterie = setTimeout(() => void tour(), SUIVI_MS);
    };
    minuterie = setTimeout(() => void tour(), SUIVI_MS);
    return () => {
      vivant = false;
      clearTimeout(minuterie);
    };
  }, [aSuivre, relire]);
  // Une carte partie avec le focus (un bouton, son texte) l'emporterait : il passe à la ligne de la carte qui prend sa place
  // dans la liste, jamais à un bouton du détail, qu'une touche de trop ferait partir.
  const racine = useRef<HTMLDivElement>(null);
  const partie = useCallback(() => {
    requestAnimationFrame(() => {
      const actif = document.activeElement;
      if (actif && actif !== document.body) return;
      racine.current?.querySelector<HTMLElement>("[data-ligne][aria-pressed=true]")?.focus();
    });
  }, []);
  // L'heure à laquelle le détail a changé de carte sans clic sur sa ligne (un départ) : la carte venue sous le pointeur attend
  // un instant avant d'accepter un clic. Posée avant l'affichage.
  const departLe = useRef(0);
  const parClic = useRef(false);
  const montree = useRef(courant?.id ?? null);
  useLayoutEffect(() => {
    const id = courant?.id ?? null;
    if (montree.current === id) return;
    montree.current = id;
    // Un clic sur une ligne lève l'attente d'un départ précédent ; un changement sans clic la pose.
    departLe.current = parClic.current ? 0 : Date.now();
    parClic.current = false;
  }, [courant?.id]);
  const stable = useCallback(() => Date.now() - departLe.current >= REMONTEE_MS, []);
  // Le menu d'une ligne : son geste choisi montre la carte (son détail ouvert, comme un clic sur la ligne), puis le détail le
  // fait, avec les gardes de son bouton.
  const { ouvrir: ouvrirMenu, appui, menu, fermer: fermerMenu } = useMenuContexte();
  const [demande, setDemande] = useState<Demande | null>(null);
  const rangDemande = useRef(0);
  const demandeFaite = useCallback(() => setDemande(null), []);
  // L'état du dernier rendu, lu au choix d'une ligne du menu (ses lignes datent de son ouverture) ; et l'heure à laquelle
  // une ligne a bougé (l'ordre de la liste, la note ou le lot au-dessus, « Plus que N h ») : une ligne vient peut-être
  // d'arriver sous le pointeur, le menu se ferme et attend un instant avant de se rouvrir.
  const vif = useRef({ ids: new Set<number>(), figee: false });
  const disposition = useRef("");
  const bougeLe = useRef(0);
  useLayoutEffect(() => {
    vif.current = { ids: new Set(liste.map((c) => c.id)), figee: courant !== null && enRoute.has(courant.id) };
    const cle = [...(racine.current?.querySelectorAll<HTMLElement>("[data-ligne]") ?? [])].map((el) => `${el.dataset.ligne}:${el.offsetTop}:${el.offsetHeight}`).join(",");
    if (cle === disposition.current) return;
    // La première mesure n'est pas un mouvement : rien n'était sous le pointeur avant.
    if (disposition.current) bougeLe.current = Date.now();
    disposition.current = cle;
    if (!menu) return;
    // Le menu ouvert disparaît sous le pointeur : ce qu'il cachait (un bouton du détail) attend aussi, comme une carte venue
    // sans clic. Ouvert au clavier (le focus sur une de ses lignes), le focus revient d'où il venait, sinon à la ligne
    // montrée ; ouvert au pointeur, il ne retourne pas dans une saisie (le clavier du téléphone s'ouvrirait).
    departLe.current = Date.now();
    fermerMenu(!!document.activeElement?.closest('[role="menuitem"]'));
    partie();
  });
  /** La carte dont le détail est à l'écran : la seule dont le menu offre le geste. */
  const aLEcran = (id: number) => id === montree.current && !!racine.current?.querySelector("[data-carte]")?.getClientRects().length;
  const demander = (id: number, geste: Demande["geste"]) => {
    // Rien pendant un geste en route sur la carte montrée, ni pour une carte partie depuis l'ouverture du menu ; le geste,
    // seulement sur la carte encore à l'écran (une autre a pu venir à sa place pendant que le menu était ouvert).
    if (vif.current.figee || !vif.current.ids.has(id) || (geste === "valider" && !aLEcran(id))) return;
    if (id !== montree.current) parClic.current = true;
    setChoisi(id);
    setOuvert(true);
    rangDemande.current += 1;
    setDemande({ id, geste, n: rangDemande.current, t: heure() });
    // Au téléphone, la liste se cache : le focus passe au détail ouvert, sauf s'il est déjà ailleurs (le texte, une fenêtre).
    requestAnimationFrame(() => {
      const a = document.activeElement;
      if (!(a instanceof HTMLElement) || a === document.body || !a.getClientRects().length) racine.current?.querySelector<HTMLElement>("[data-carte]")?.focus();
    });
  };
  // Les genres sûrs et connus qui ont au moins deux cartes : une seule se valide sur sa carte.
  const lots = new Map<string, Carte[]>();
  for (const c of liste) if (c.lot && TC.genresAction[groupe(c)]) lots.set(groupe(c), [...(lots.get(groupe(c)) ?? []), c]);
  const enLot = [...lots].filter(([, l]) => l.length > 1);
  // Les cartes d'un même lancement, deux au moins ; pas quand elles sont toutes dans un lot déjà offert au-dessus.
  const lancements = new Map<string, { titre: string; l: Carte[] }>();
  for (const c of liste) if (c.lancement && !c.photos) lancements.set(c.lancement.id, { titre: c.lancement.titre, l: [...(lancements.get(c.lancement.id)?.l ?? []), c] });
  const groupes: { cle: string; titre: string; l: Carte[]; corps: Record<string, unknown> }[] = [
    ...enLot.map(([g, l]) => ({ cle: g, titre: TC.genresAction[g], l, corps: { geste: "lot", domaine: g.split(":")[0], genre: g.split(":")[1] } })),
    ...[...lancements]
      .filter(([, { l }]) => l.length > 1 && !enLot.some(([, x]) => l.every((c) => x.includes(c))))
      .map(([id, { titre, l }], _i, tous) => {
        // Deux lancements du même travail : numérotés, pour qu'on les distingue.
        const memes = tous.filter(([, x]) => x.titre === titre);
        const n = memes.findIndex(([x]) => x === id) + 1;
        return { cle: id, titre: memes.length > 1 ? TSF.lancement(titre, n) : titre, l, corps: { geste: "lancement", lancement: id } };
      }),
  ];
  /** La carte part-elle avec le groupe en route ? Ses gestes attendent alors. */
  const dansLeLot = (c: Carte) => lotEnRoute !== null && ((!!c.lot && groupe(c) === lotEnRoute) || c.lancement?.id === lotEnRoute);
  const validerLot = async (g: string, l: Carte[], corps: Record<string, unknown>) => {
    if (cloneAttend || lotEnRoute !== null || l.some((c) => enRoute.has(c.id))) return;
    setNote(null);
    setLotEnRoute(g);
    try {
      const ids = l.map((c) => c.id);
      const r = await poster("/api/clone/a-valider", { ...corps, ids });
      // Le clone attend désormais : la page se relit, « Tout valider » s'éteint ; le refus se dit en attendant.
      if (r.corps.attente === true) {
        setNote(typeof r.corps.erreur === "string" ? r.corps.erreur : TC.erreurGenerale);
        return router.refresh();
      }
      // Une panne n'empêche pas la suite chez le clone : la file relue dit ce qui est parti.
      if (!r.ok) setNote(typeof r.corps.erreur === "string" ? r.corps.erreur : TC.erreurGenerale);
      else if (Number(r.corps.valides) < ids.length) setNote(TC.lotPartiel(Number(r.corps.valides) || 0, ids.length));
      await relire();
    } finally {
      setLotEnRoute(null);
    }
  };
  // La note, une zone d'état toujours là (annoncée quand elle change) ; l'annulation d'un envoi, à côté.
  const zoneNote = (
    <div className={note || envoi !== null ? "flex flex-wrap items-center gap-3 px-3 pb-2 @max-[700px]:px-1" : "sr-only"}>
      <p aria-hidden="true" className={note ? "m-0 text-[14px] text-c-texte-2" : "sr-only"}>
        {note}
      </p>
      {envoi !== null && (
        <button
          type="button"
          aria-disabled={mailEnRoute}
          className={`text-[14px] font-medium text-c-texte hover:underline ${OCCUPE_LIEN}`}
          onClick={() => !mailEnRoute && setAnnuler(envoi.id)}
          data-testid="annuler-envoi"
        >
          {TC.annulerEnvoi}
        </button>
      )}
    </div>
  );
  // Les brouillons du premier service, à la suite de la file (ils ne sont pas dans la toile). Leur clé et celle de leur colonne,
  // les mêmes dans les deux mises en page : la file se vide ou se remplit sans perdre une correction ni un geste en route.
  const suite = (
    <Fragment key="suite">
      {brouillons?.map((b) => (
        <CarteBrouillon key={`${b.id}-${b.etat}`} brouillon={b} relire={relireBrouillons} />
      ))}
      {brouillons && <PreparerBrouillons relire={relireBrouillons} eteint={cloneAttend} />}
    </Fragment>
  );
  const fenetreAnnuler = (
    <Confirmer
      question={TC.annulerEnvoiConfirmer}
      action={TC.annulerEnvoi}
      ouvert={annuler !== null}
      fermer={() => setAnnuler(null)}
      renoncer={TC.laisserPartir}
      faire={async () => {
        const cible = annuler;
        const r = await poster("/api/clone/journal", { geste: "annuler", id: cible });
        // Annulé, ou plus annulable : le bouton disparaît ; une panne le garde, le mail pouvant encore partir. Un envoi
        // plus récent garde le sien.
        if (r.ok || r.corps.erreur === TC.dejaParti) setEnvoi((e) => (e?.id === cible ? null : e));
        setNote(r.ok ? TC.envoiAnnule : typeof r.corps.erreur === "string" ? r.corps.erreur : TC.erreurGenerale);
      }}
    />
  );
  // La zone d'état, toujours rendue hors de la colonne qui se cache au téléphone : la note y est annoncée quand elle change.
  const annonce = (
    <p role="status" className="sr-only">
      {note}
    </p>
  );
  // Une carte choisie dans la recherche (la planche Recherche, `versEcran('A-valider', { id })`) : elle devient la carte
  // montrée, son détail ouvert, le focus sur sa ligne (sur le détail au téléphone, où il prend la place de la liste), et elle
  // ressort. Venue sans clic sur sa ligne, même si elle était déjà montrée, elle attend un instant avant d'accepter un clic
  // (departLe). Rien ne change pendant un geste en route. Une carte absente de la liste (arrivée depuis le chargement) la fait
  // relire une fois ; elle est montrée si elle y est dans les dix secondes.
  const arretEclat = useRef<(() => void) | null>(null);
  useEffect(() => () => arretEclat.current?.(), []);
  const pendante = useRef<{ id: number; t: number } | null>(null);
  const ligneDe = (id: number) => [...(racine.current?.querySelectorAll<HTMLElement>("[data-ligne]") ?? [])].find((el) => el.dataset.testid === `ligne-${id}`);
  const montrer = (id: number) => {
    if (courant !== null && courant.id !== id && enRoute.has(courant.id)) return;
    departLe.current = Date.now();
    parClic.current = false;
    setChoisi(id);
    setOuvert(true);
    const visible = () => {
      const l = ligneDe(id);
      if (!l) return null;
      return l.getClientRects().length ? l : racine.current?.querySelector<HTMLElement>("[data-carte]");
    };
    arretEclat.current?.();
    arretEclat.current = eclater(visible, 160, (el) => el.focus({ preventScroll: true }));
  };
  useCible("a-valider", (v) => {
    // La dernière demande l'emporte : une carte encore attendue ne viendra plus prendre sa place.
    pendante.current = null;
    const id = Number(v);
    if (!Number.isSafeInteger(id)) return;
    if (liste.some((c) => c.id === id)) return montrer(id);
    pendante.current = { id, t: Date.now() };
    void relire();
  });
  useEffect(() => {
    const p = pendante.current;
    if (!p || !liste.some((c) => c.id === p.id)) return;
    pendante.current = null;
    if (Date.now() - p.t < 10_000) montrer(p.id);
    // montrer lit l'état du rendu : seule l'arrivée de la liste compte ici.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [liste]);
  // Rien à valider (la toile, .vide) : la tête du clone et le titre, au milieu ; les brouillons à la suite, en pleine
  // largeur, s'il y en a.
  if (!liste.length)
    return (
      <div ref={racine} className="flex min-h-0 flex-1 flex-col overflow-y-auto p-8 @max-[700px]:px-4 @max-[700px]:pt-1 @max-[700px]:pb-4">
        <div className="flex flex-1 flex-col items-center justify-center gap-3">
          <VisageClone place="milieu" className="size-24" />
          <h1 className="m-0 text-[24px] leading-[30px] font-medium text-c-texte">{TC.rienAValider}</h1>
        </div>
        <div key="colonne" className="mx-auto flex w-full max-w-[640px] flex-col gap-4">
          {zoneNote}
          {suite}
        </div>
        {annonce}
        {fenetreAnnuler}
      </div>
    );
  // Un geste en route sur la carte montrée : on ne change pas de carte avant sa réponse (un refus ou la fenêtre de la preuve
  // se dit sur elle).
  const figee = courant !== null && enRoute.has(courant.id);
  return (
    <div
      ref={racine}
      className="mx-auto grid min-h-0 w-full max-w-[1160px] flex-1 grid-cols-[340px_minmax(0,1fr)] grid-rows-[minmax(0,1fr)] gap-6 p-8 @max-[700px]:flex @max-[700px]:flex-col @max-[700px]:gap-0 @max-[700px]:px-4 @max-[700px]:pt-1 @max-[700px]:pb-4"
    >
      <div key="colonne" className={`-m-[3px] flex min-h-0 flex-col gap-1 overflow-y-auto p-[3px] [scrollbar-color:var(--c-trait)_transparent] [scrollbar-width:thin] ${detailOuvert ? "@max-[700px]:hidden" : ""}`}>
        <h1 className={TITRE_A_VALIDER}>{TC.aValider}</h1>
        {groupes.map(({ cle: g, titre, l, corps }) => (
          <div key={g} className="mb-2 flex items-center justify-between gap-3 rounded-[14px] bg-c-carte p-3 text-c-texte" data-testid={`lot-${g}`}>
            <b className="min-w-0 text-[14px] leading-5 font-medium">{titre}</b>
            <button
              type="button"
              className={`${PLEIN} ${cloneAttend ? ETEINT : OCCUPE}`}
              disabled={l.some((c) => corrigees.has(c.id) || !montrees.has(c.id))}
              aria-disabled={cloneAttend || lotEnRoute !== null || l.some((c) => enRoute.has(c.id))}
              aria-label={`${TC.toutValider(l.length)}\u00a0: ${titre}`}
              onClick={() => void validerLot(g, l, corps)}
            >
              {TC.toutValider(l.length)}
            </button>
          </div>
        ))}
        {zoneNote}
        {liste.map((c) => {
          const service = serviceDe(c, comptes);
          const heures = maintenant === null ? null : heuresRestantes(c.expire, maintenant);
          const on = c.id === courant?.id;
          // Ses lignes, lues à l'ouverture, aux conditions de ses boutons : rien pendant un geste en route sur elle, sur son lot
          // ou sur la carte montrée (on n'en change pas avant sa réponse).
          const ouvrirIci = (e: Ouverture | React.MouseEvent<Element>) => {
            const corps = texteCorrigeable(c.apercu);
            const edite = editions.get(c.id);
            const edition = (corps !== null && edite !== undefined) || ordres.has(c.id);
            // La ligne vient peut-être d'arriver sous le pointeur (la liste a changé, ou le détail vient de changer de carte
            // sans clic) : rien d'offert pendant un instant, le menu du système reste.
            if (Date.now() - bougeLe.current < REMONTEE_MS || !stable()) return false;
            // Le geste, seulement sur la carte dont le détail est à l'écran : ce qui part est ce qui se voit.
            const montreeIci = aLEcran(c.id);
            const lignes = lignesDeCarte(
              { plancher: !!c.plancher, mail: corps !== null || !!c.photos, montree: montreeIci, vide: corps !== null && !(edite ?? corps).trim(), edition },
              // Des photos en route : rien à décider. Leur envoi arrêté a son propre geste, sur la carte ; il ne reste qu'à l'écarter.
              { attend: figee || enRoute.has(c.id) || dansLeLot(c) || envoiEnRoute(c.photos), eteinte: cloneAttend, arrete: !!c.photos?.envoi },
              { valider: () => demander(c.id, "valider"), modifier: () => demander(c.id, "modifier"), ecarter: () => demander(c.id, "ecarter") },
              { geste: gesteDeCarte(c), modifier: TC.modifier, ecarter: TC.ecarter },
            );
            return ouvrirMenu(e, titreDeCarte(c), lignes);
          };
          return (
            <button
              key={c.id}
              type="button"
              data-ligne={c.id}
              data-testid={`ligne-${c.id}`}
              aria-pressed={on}
              aria-disabled={figee || undefined}
              onContextMenu={ouvrirIci}
              onPointerDown={(e) => appui(e, ouvrirIci)}
              onClick={(e) => {
                if (figee) return;
                const ligne = e.currentTarget;
                if (c.id !== courant?.id) parClic.current = true;
                setChoisi(c.id);
                setOuvert(true);
                // Au téléphone, la liste se cache : le focus passe au détail ouvert.
                requestAnimationFrame(() => {
                  if (!ligne.getClientRects().length) racine.current?.querySelector<HTMLElement>("[data-carte]")?.focus();
                });
              }}
              className={`flex w-full items-center gap-3.5 rounded-[14px] border-0 p-3 text-left text-[13px] leading-5 text-c-texte-2 select-none @max-[700px]:px-2 ${SANS_MENU_SYSTEME_TEL} ${on ? "bg-c-choisi" : "bg-transparent hover:bg-c-carte"}`}
            >
              <LogoOutil service={service} />
              <span className="min-w-0">
                <b className="block truncate text-[15px] leading-[22px] font-medium text-c-texte">{titreDeCarte(c)}</b>
                {service && <span className="block truncate">{service.nom}</span>}
                {envoiEnRoute(c.photos) && <span className="mt-0.5 block text-[12.5px] leading-[17px]">{TC.envoiEnCours}</span>}
                {heures !== null && !envoiEnRoute(c.photos) && <span className="mt-0.5 block text-[12.5px] leading-[17px] font-medium text-c-ambre">{TC.plusQue(heures)}</span>}
              </span>
            </button>
          );
        })}
        {suite}
      </div>
      {courant && (
        <DetailAValider
          key={courant.id}
          carte={courant}
          service={serviceDe(courant, comptes)}
          ouvert={detailOuvert}
          fermer={() => {
            setOuvert(false);
            requestAnimationFrame(() => racine.current?.querySelector<HTMLElement>("[data-ligne][aria-pressed=true]")?.focus());
          }}
          partie={partie}
          stable={stable}
          bloquee={dansLeLot(courant)}
          eteinte={cloneAttend}
          occuper={occuper}
          facteurs={facteurs}
          relire={relire}
          signaler={(t, e) => {
            setNote(t);
            // Un nouvel envoi remplace le précédent ; un autre geste laisse l'annulation en place.
            if (e) setEnvoi(e);
          }}
          edite={editions.get(courant.id)}
          editer={editer}
          ordre={ordres.get(courant.id) ?? null}
          ordonner={ordonner}
          voir={voir}
          demande={demande?.id === courant.id ? demande : null}
          demandeFaite={demandeFaite}
        />
      )}
      {menu}
      {annonce}
      {fenetreAnnuler}
    </div>
  );
}

/** La minute en cours, lue au navigateur seulement (null au rendu du serveur) : le délai d'une carte se recalcule chaque minute. */
function useMinute(): number | null {
  const m = useSyncExternalStore(suivreMinute, lireMinute, () => null);
  return m === null ? null : m * 60_000;
}
const lireMinute = () => Math.floor(Date.now() / 60_000);
function suivreMinute(rappel: () => void) {
  const t = setInterval(rappel, 15_000);
  return () => clearInterval(t);
}

/**
 * Le logo de l'outil d'une carte (la toile, .logo-outil) : 40 px, blanc, l'image à 24 px ; sans logo, l'initiale du service.
 * `petit` : la ligne du Journal (.fait-ligne .logo-outil), 36 px au rayon de 9, l'image à 22 px. `detail` : sur la carte,
 * blanche elle aussi, l'initiale est sur un fond creusé.
 */
export function LogoOutil({ service, petit = false, detail = false }: { service: { nom: string; logo: string | null } | null; petit?: boolean; detail?: boolean }) {
  const [casse, setCasse] = useState(false);
  const logo = !!service?.logo && !casse;
  const creux = detail && !!service && !logo;
  return (
    <span aria-hidden="true" className={`grid flex-none place-items-center ${creux ? "bg-c-creux" : "bg-white"} ${petit ? "size-9 rounded-[9px]" : "size-10 rounded-[10px]"}`}>
      {logo ? (
        // eslint-disable-next-line @next/next/no-img-element -- un logo copié sur notre domaine (public/logos/), petit, sans optimisation à faire
        <img src={service.logo!} alt="" referrerPolicy="no-referrer" className={`object-contain ${petit ? "size-[22px]" : "size-6"}`} onError={() => setCasse(true)} />
      ) : (
        service && <span className={`text-[17px] font-[600] ${creux ? "text-c-texte" : "text-[#202124]"}`}>{service.nom.slice(0, 1).toUpperCase()}</span>
      )}
    </span>
  );
}

/** Un ensemble d'identifiants, avec ou sans id (le même s'il ne change pas). */
function basculer(s: Set<number>, id: number, oui: boolean): Set<number> {
  if (s.has(id) === oui) return s;
  const n = new Set(s);
  if (oui) n.add(id);
  else n.delete(id);
  return n;
}

/**
 * Une ligne de l'aperçu : son nom, puis sa valeur. `brut` (l'argument d'un appel tiers, W9) garde les retours à la ligne :
 * une commande en début de ligne, glissée par un contenu lu, se voit comme une ligne à part et pas comme un mot d'une phrase.
 */
export function Ligne({ nom, brut, children }: { nom: string; brut?: boolean; children: React.ReactNode }) {
  return (
    <div className="flex min-w-0 gap-3 text-[14.5px]">
      <span className="w-24 flex-none text-c-texte-3 @max-[700px]:w-20">{nom}</span>
      <span className={`min-w-0 flex-1 break-words${brut ? " whitespace-pre-wrap" : ""}`} suppressHydrationWarning>
        {children}
      </span>
    </div>
  );
}

/**
 * Un champ de l'aperçu dans la grille de la toile (À valider, .apercu .champs) : le nom en gris, puis la valeur, en deux
 * cellules d'une grille à deux colonnes.
 */
function Champ({ nom, brut, children }: { nom: string; brut?: boolean; children: React.ReactNode }) {
  return (
    <>
      <span className="text-c-texte-3">{nom}</span>
      <b className={`min-w-0 font-normal break-words${brut ? " whitespace-pre-wrap" : ""}`} suppressHydrationWarning>
        {children}
      </b>
    </>
  );
}

/**
 * Le début et la fin d'un événement, dans le fuseau du navigateur. Le serveur, à l'heure universelle, écrit une autre heure,
 * et React garde ce texte-là quand il reprend la page (suppressHydrationWarning tait l'écart sans le corriger) : la clé
 * change une fois le fuseau lu, et l'heure s'écrit de nouveau.
 */
function Heures({ debut, fin }: { debut: string; fin: string }) {
  const fuseau = useSyncExternalStore(rien, lireFuseau, () => "");
  return (
    <span key={fuseau} suppressHydrationWarning>
      {plage(debut, fin)}
    </span>
  );
}

/**
 * Un événement modifié : avant et après pour une heure vraiment changée ; le nouveau titre, s'il change (la phrase dit
 * l'ancien). Deux écritures d'une même heure se comparent dans le fuseau du navigateur ; tant qu'il n'est pas lu, telles
 * quelles, pour que le serveur et le navigateur commencent par les mêmes lignes.
 */
function Modifie({ apercu: a, Rangee }: { apercu: ApercuModification; Rangee: typeof Ligne }) {
  const fuseau = useSyncExternalStore(rien, lireFuseau, () => "");
  const ev = a.evenement;
  const memeHeure = (x: { debut: string; fin: string }, debut: string, fin: string) => (fuseau ? plage(x.debut, x.fin) === plage(debut, fin) : x.debut === debut && x.fin === fin);
  const changeHeure = !!(a.debut && a.fin) && (!ev || !memeHeure(ev, a.debut, a.fin));
  const nouveauTitre = a.titre && a.titre !== ev?.titre ? a.titre : null;
  return (
    <>
      {nouveauTitre && <Rangee nom={TC.nouveauTitre}>{nouveauTitre}</Rangee>}
      {ev && changeHeure && <Rangee nom={TC.avant}><Heures debut={ev.debut} fin={ev.fin} /></Rangee>}
      {changeHeure && <Rangee nom={TC.apres}><Heures debut={a.debut!} fin={a.fin!} /></Rangee>}
      {ev && !changeHeure && <Rangee nom={TC.quand}><Heures debut={ev.debut} fin={ev.fin} /></Rangee>}
      {ev && ev.avec.length > 0 && <Rangee nom={TC.invites}>{ev.avec.join(", ")}</Rangee>}
    </>
  );
}

/**
 * Ce qui partira, hors du texte d'un mail : à qui, l'objet, les pièces jointes ; quand, les invités ; l'étiquette ; avant et après. `Rangee` :
 * la forme d'un champ (une ligne pour le journal, une paire de cellules pour la grille d'À valider). `disparues` : les pièces du
 * mail qui n'existent plus, que l'aperçu ne porte pas (À valider ; le journal n'en sait rien).
 */
export function ApercuFixe({ apercu: a, disparues = 0, Rangee = Ligne }: { apercu: Apercu; disparues?: number; Rangee?: typeof Ligne }) {
  if (estMail(a)) {
    const pieces = a.pieces ?? [];
    return (
      <>
        {/* Sans nom confirmé, l'action dit déjà l'adresse. */}
        {a.a.nom && <Rangee nom={TC.a}>{a.a.adresse}</Rangee>}
        <Rangee nom={TC.objet}>{a.sujet}</Rangee>
        {/* Ce que le mail emporte, avant son texte : une pièce par ligne. */}
        {pieces.length + disparues > 0 && (
          <Rangee nom={TC.pieces.duMail(pieces.length + disparues)}>
            {pieces.map((p, i) => (
              <span key={i} className="block" data-testid="piece-du-mail">
                {ligneDePiece(p)}
              </span>
            ))}
            {disparues > 0 && (
              <span className="block font-medium" data-testid="pieces-disparues">
                {TC.pieces.disparues(disparues)}
              </span>
            )}
          </Rangee>
        )}
      </>
    );
  }
  // La question d'un visiteur, en entier : ses retours à la ligne et ses mots, tels qu'il les a écrits. Le journal n'en a plus le
  // texte une fois la réponse remise.
  if (estQuestion(a))
    return (
      <>
        {a.sujet && <Rangee nom={TC.sujet}>{a.sujet}</Rangee>}
        {a.question && <Rangee nom={TC.question} brut>{a.question}</Rangee>}
      </>
    );
  if (estArchive(a)) return a.mail ? <Rangee nom={TC.objet}>{a.mail.sujet}</Rangee> : null;
  if (estEvenement(a))
    return (
      <>
        <Rangee nom={TC.quand}><Heures debut={a.debut} fin={a.fin} /></Rangee>
        {a.avec.length > 0 && <Rangee nom={TC.invites}>{a.avec.map((x) => x.adresse).join(", ")}</Rangee>}
      </>
    );
  if (estEtiquette(a))
    return (
      <>
        <Rangee nom={TC.etiquette}>{a.etiquette}</Rangee>
        {a.mail && <Rangee nom={TC.objet}>{a.mail.sujet}</Rangee>}
      </>
    );
  if (estModification(a)) return <Modifie apercu={a} Rangee={Rangee} />;
  if (estReponse(a)) return a.evenement ? <Rangee nom={TC.quand}><Heures debut={a.evenement.debut} fin={a.evenement.fin} /></Rangee> : null;
  // Un appel tiers : chaque argument, tel qu'il partira ; la phrase dit déjà le service et l'outil.
  if (estTiers(a)) return Object.entries(a.arguments).map(([k, v]) => <Rangee key={k} nom={k} brut>{valeurArgument(v)}</Rangee>);
  return null;
}

function DetailAValider({
  carte: c,
  service,
  ouvert,
  fermer,
  partie,
  stable,
  bloquee,
  eteinte,
  occuper,
  facteurs,
  relire,
  signaler,
  edite,
  editer,
  ordre: ordreGarde,
  ordonner,
  voir,
  demande,
  demandeFaite,
}: {
  carte: Carte;
  service: { nom: string; logo: string | null } | null;
  /** Au téléphone, le détail ouvert prend la place de la liste ; fermé, il se cache. */
  ouvert: boolean;
  fermer: () => void;
  /** Ce qu'en fait la file quand la carte part avec le focus. */
  partie: () => void;
  /** Faux juste après le départ d'une carte : celle-ci vient peut-être de prendre sa place sous le pointeur, elle attend. */
  stable: () => boolean;
  /** Son lot est en route : la carte attend, sans geste ni correction. */
  bloquee: boolean;
  /** Le clone attend : « Valider » est éteint, « Écarter » reste. */
  eteinte: boolean;
  occuper: (id: number, oui: boolean, mail: boolean) => void;
  facteurs: Facteurs;
  relire: () => Promise<unknown>;
  signaler: (t: string | null, envoi?: { id: number; part: number }) => void;
  /** Le texte en édition, gardé par la file (undefined : la lecture) ; editer(id, null) rend la lecture. */
  edite: string | undefined;
  editer: (id: number, t: string | null) => void;
  /** L'ordre des photos en modification, gardé de même (null : la lecture). */
  ordre: OrdrePhotos | null;
  ordonner: (id: number, o: OrdrePhotos | null) => void;
  /** Le détail est montré : la carte compte pour vue (le lot l'attend). */
  voir: (id: number) => void;
  /** Le geste choisi dans le menu de sa ligne, à faire une fois, comme un clic sur son bouton. */
  demande: Demande | null;
  demandeFaite: () => void;
}) {
  const router = useRouter();
  const corps = texteCorrigeable(c.apercu);
  // La lecture, puis « Modifier » qui ouvre l'édition (la toile) ; « Annuler » rend le texte du clone.
  const edition = corps !== null && edite !== undefined;
  const texte = edition ? edite : (corps ?? "");
  // Le geste en route : les boutons attendent la réponse de la porte.
  const [occupe, setOccupe] = useState(false);
  const [souci, setSouci] = useState<string | null>(null);
  // Le plancher : la fenêtre de la preuve d'identité, ouverte au clic, ou sur le refus de la porte avec les facteurs qu'elle
  // vient de lire.
  const [preuve, setPreuve] = useState(false);
  const [facteursLus, setFacteursLus] = useState<Facteurs | null>(null);
  // Un engagement hors du plancher : sa confirmation.
  const [confirmer, setConfirmer] = useState(false);
  const modifie = edition && corps !== null && texte !== corps;
  const racine = useRef<HTMLElement>(null);
  // Des photos : leur ordre se modifie tant que rien n'est parti ; en route, rien ne se décide.
  const photos = c.photos;
  const part = envoiEnRoute(photos);
  const ordre = photos && !photos.envoi ? ordreGarde : null;
  const ordonne = !!photos && !!ordre && !memeOrdre(ordre.liste, photos.liste);
  // Les boutons changent quand l'envoi part, s'arrête ou reprend : le focus que l'un d'eux portait revient à la carte.
  const etatEnvoi = photos?.envoi?.etat;
  const etatAvant = useRef(etatEnvoi);
  useEffect(() => {
    if (etatAvant.current === etatEnvoi) return;
    etatAvant.current = etatEnvoi;
    if (document.activeElement === document.body && racine.current?.getClientRects().length) racine.current.focus({ preventScroll: true });
  }, [etatEnvoi]);
  // Partie avec le focus en elle (avant que le DOM ne l'ôte) : la file le passe à la ligne choisie.
  const suite = useRef(partie);
  useEffect(() => {
    suite.current = partie;
  });
  useLayoutEffect(() => {
    const el = racine.current;
    const p = suite;
    const id = c.id;
    return () => {
      // Ou sur sa ligne (le menu de la ligne lui rend le focus) : la ligne part avec elle.
      const a = document.activeElement;
      if (el?.contains(a) || (a instanceof HTMLElement && a.dataset.ligne === String(id))) p.current();
    };
  }, [c.id]);
  // Montrée (à l'ordinateur toujours, au téléphone une fois ouverte) : la carte est vue.
  useEffect(() => {
    if (racine.current?.getClientRects().length) voir(c.id);
  }, [ouvert, voir, c.id]);
  const modifierBtn = useRef<HTMLButtonElement>(null);
  const champ = useRef<HTMLTextAreaElement>(null);
  const geste = gesteDeCarte(c);
  const origine = causeEnMots(c.cause, c.apercu);
  // Qui a préparé l'action : le clone, par son prénom, ou l'agent de la tâche (docs/clones-et-agents.md, règle 5). Rien tant
  // que la liste des agents n'est pas lue, ni pour un agent supprimé depuis : un autre nom serait faux.
  const { agents } = useAgents();
  const nomClone = useProfilClone().nom;
  const par = c.agent === undefined ? null : c.agent === PREMIER ? nomClone : (agents?.find((a) => a.id === c.agent)?.prenom ?? null);
  // Une routine à relais : l'agent dont le clone a repris le travail.
  const relais = c.cause?.genre === "routine" ? c.cause.relais : undefined;
  const titre = titreDeCarte(c);
  const attend = occupe || bloquee || part;
  const aConfirmer = c.genre === "engager" && !c.plancher;
  // apresPreuve : le geste repart seul après la preuve d'identité ; un second refus se dit, sans rouvrir la fenêtre.
  const agir = async (g: "oui" | "non" | "retirer", apresPreuve = false) => {
    if (attend) return;
    signaler(null);
    setSouci(null);
    setOccupe(true);
    occuper(c.id, true, estMail(c.apercu));
    try {
      const decision = g !== "oui" ? g : modifie || ordonne ? "modifier" : "oui";
      const detail = decision === "retirer" ? { photo: photos?.envoi?.photo } : decision !== "modifier" ? {} : ordonne ? { photos: ordre.liste.map((p) => p.id) } : { corps: texte };
      const r = await poster("/api/clone/a-valider", { geste: decision, id: c.id, ...detail });
      if (!r.ok) {
        const erreur = typeof r.corps.erreur === "string" ? r.corps.erreur : TC.erreurGenerale;
        // Le clone attend désormais (lot 3 de l'audit, 3.5) : la page se relit, « Valider » s'éteint ; rien n'est parti, et
        // le refus se dit sur la carte (une lecture du paiement en panne laisserait sinon « Valider » allumé sans un mot).
        if (r.corps.attente === true) {
          setSouci(erreur);
          return router.refresh();
        }
        if (r.corps.preuve === true) {
          // La fenêtre dit déjà ce qu'elle attend : rien sur la carte, sauf un second refus après la preuve.
          if (apresPreuve) setSouci(erreur);
          else {
            const f = r.corps.facteurs as Partial<Facteurs> | undefined;
            if (f && typeof f.cle === "boolean" && typeof f.code === "boolean") setFacteursLus({ cle: f.cle, code: f.code });
            setPreuve(true);
          }
          return;
        }
        // Une proposition close ailleurs, ou échue : la carte disparaît à la relecture, le refus reste dit à l'écran.
        if (r.corps.erreur === TC.dejaTraitee || r.corps.erreur === TC.expiree) {
          signaler(erreur);
          editer(c.id, null);
          ordonner(c.id, null);
          await relire();
        } else {
          // L'envoi de ses photos avance déjà : la carte relue le montre, sans refus à lire.
          if (erreur !== TC.envoiEnCours) setSouci(erreur);
          // Une panne (le délai dépassé) : l'action a pu partir chez le clone ; la file relue le dit.
          if (erreur === TC.erreurGenerale || erreur === TC.envoiEnCours) await relire();
        }
        return;
      }
      editer(c.id, null);
      // L'ordre gardé reste à l'écran jusqu'à la file relue : la grille ne revient pas un instant à celui d'avant.
      // Un mail parti chez Gmail attend dans sa fenêtre : il s'annule depuis l'écran.
      if (Number.isInteger(r.corps.envoi)) {
        const part = Date.parse(String(r.corps.part ?? ""));
        signaler(TC.envoiEnCours, { id: r.corps.envoi as number, part: Number.isNaN(part) ? Date.now() + 20_000 : part });
      }
      await relire();
      ordonner(c.id, null);
    } finally {
      setOccupe(false);
      occuper(c.id, false, false);
    }
  };
  const valider = async () => {
    // Venue à l'instant sous le pointeur à la place d'une autre, elle attend : un clic de trop ne la fait pas partir.
    if (attend || eteinte || !stable()) return;
    setSouci(null);
    if (c.plancher) {
      // Au plancher, la preuve tient lieu de confirmation : sauf une preuve donnée ici il y a moins de 10 minutes (la toile).
      if (Date.now() - preuveIci >= PREUVE_MS) {
        // Les facteurs lus à l'instant : une clé posée ou retirée ailleurs depuis l'ouverture de la page compte. La carte
        // est en route le temps de la lecture : on n'en change pas.
        setOccupe(true);
        occuper(c.id, true, false);
        const f = await lireJson<{ facteurs?: Facteurs }>("/api/clone/preuve");
        setOccupe(false);
        occuper(c.id, false, false);
        if (f?.facteurs) setFacteursLus(f.facteurs);
        return setPreuve(true);
      }
    }
    if (aConfirmer) return setConfirmer(true);
    void agir("oui");
  };
  // Le geste demandé par le menu de la ligne : celui du bouton, avec ses gardes (« Écarter » et « Modifier » attendent comme
  // eux ; le geste passe par valider). Fait une fois, puis oublié.
  const faireDemande = useRef<(g: Demande["geste"]) => void>(() => undefined);
  // L'édition ouverte par le menu : le texte prend le focus une fois rendu (la demande arrive hors d'un clic, son rendu suit).
  const versChamp = useRef(false);
  useEffect(() => {
    faireDemande.current = (g) => {
      // Un mail sans texte ne part pas, comme son bouton éteint (revu ici : le texte a pu changer depuis l'ouverture).
      if (g === "valider") {
        if (!edition && !ordre && !photos?.envoi && (corps === null || texte.trim())) void valider();
      }
      else if (g === "ecarter") {
        if (stable() && !edition && !ordre) void agir("non");
      } else if (photos) {
        if (!attend && !photos.envoi && !ordre) ordonner(c.id, ordreDe(photos.liste));
      } else if (!attend && corps !== null && !edition) {
        versChamp.current = true;
        editer(c.id, corps);
      }
    };
  });
  useEffect(() => {
    if (!edition || !versChamp.current) return;
    versChamp.current = false;
    champ.current?.focus();
  }, [edition]);
  // Faite une seule fois (le mode strict de React rejoue les effets d'un détail neuf), et seulement si elle est fraîche.
  const faite = useRef(0);
  useEffect(() => {
    if (!demande || demande.n === faite.current) return;
    faite.current = demande.n;
    demandeFaite();
    if (heure() - demande.t < DEMANDE_MS) faireDemande.current(demande.geste);
  }, [demande, demandeFaite]);
  return (
    // La toile, .detail : l'en-tête (le logo et l'origine), l'aperçu, puis les boutons. Le focus y vient quand il s'ouvre au
    // téléphone (tabIndex -1 : jamais au tabulateur) ; un fin liseré au clavier seulement.
    <section
      ref={racine}
      aria-label={titre}
      data-testid={`carte-${c.id}`}
      data-carte
      tabIndex={-1}
      className={`relative flex max-h-full min-h-0 flex-col gap-5 self-start overflow-x-hidden overflow-y-auto rounded-[18px] bg-c-carte px-8 py-7 text-c-texte outline-none [scrollbar-color:var(--c-trait)_transparent] [scrollbar-width:thin] [html:not(.souris)_&:focus-visible]:shadow-[inset_0_0_0_1px_var(--c-accent)] @max-[700px]:flex-1 @max-[700px]:gap-4 @max-[700px]:self-stretch @max-[700px]:rounded-[16px] @max-[700px]:p-4 ${ouvert ? "" : "@max-[700px]:hidden"}`}
    >
      {/* Au téléphone, le retour à la liste (la toile, .retour-tel) ; pendant l'envoi des photos aussi, qui continue sans la carte. */}
      <button
        type="button"
        aria-disabled={occupe || bloquee || undefined}
        onClick={() => !(occupe || bloquee) && fermer()}
        className={`${OCCUPE_LIEN} -my-1 -ml-1.5 hidden h-11 flex-none items-center gap-1.5 self-start rounded-[20px] border-0 bg-transparent px-2 text-[15px] font-medium text-c-texte @max-[700px]:flex`}
      >
        <IconeClone nom="chevronGauche" className="size-[18px]" />
        {TC.aValider}
      </button>
      {/* L'action entière, à toutes les tailles (la toile ne la montre qu'au téléphone) : la ligne de la liste la coupe, et
          l'aperçu ne redit ni l'adresse sans nom, ni l'outil d'un appel tiers. */}
      <div className={photos ? "ph-defile" : "contents"}>
        <h2 className="av-titre m-0 text-[22px] leading-7 font-medium tracking-[-0.6px] [overflow-wrap:anywhere] text-c-texte">{titre}</h2>
        <div className="flex flex-none items-center gap-3.5">
          <LogoOutil service={service} detail />
          <span className="min-w-0 flex-1 text-[14px] leading-5 text-c-texte-2">
            {origine && (
              <b className="block text-[18px] leading-[26px] font-medium [overflow-wrap:anywhere] text-c-texte" data-testid="cause">
                {origine}
              </b>
            )}
            {par && <span className="block [overflow-wrap:anywhere]" data-testid="par">{relais === undefined ? TC.preparePar(par) : TC.prepareDApres(par, agents?.find((a) => a.id === relais)?.prenom ?? null)}</span>}
            {relais !== undefined && <span className="mt-1 block text-c-texte">{TC.relaisPrudence}</span>}
            {c.signaux?.map((x) => (
              <span key={x} className="mt-1 block text-c-texte" data-testid={`signal-${x}`}>
                {TC.signaux[x]}
              </span>
            ))}
          </span>
        </div>
        {photos && <GrillePhotos photos={photos} ordre={ordre} changer={(o) => ordonner(c.id, o)} attend={attend} />}
      </div>
      {!photos && (
        <div className="flex flex-col gap-3 rounded-[14px] bg-c-creux px-[22px] py-5 text-[15px] leading-6 text-c-texte @max-[700px]:p-4">
          <div className="grid grid-cols-[auto_minmax(0,1fr)] gap-x-4 gap-y-1 text-[14px] leading-[22px] empty:hidden">
            <ApercuFixe apercu={c.apercu} disparues={c.piecesDisparues} Rangee={Champ} />
            {/* Chez Gmail, la signature discrète part avec le texte (lot C4.2) : l'aperçu la montre, telle quelle. */}
            {estMail(c.apercu) && c.apercu.signature && <Champ nom={TC.signature}>{c.apercu.signature}</Champ>}
          </div>
          {corps !== null && !edition && corps && <p className="m-0 break-words whitespace-pre-line">{corps}</p>}
          {corps !== null && edition && (
            <>
              <label className="sr-only" htmlFor={`brouillon-${c.id}`}>
                {TC.leTexte}
              </label>
              <textarea
                id={`brouillon-${c.id}`}
                value={texte}
                readOnly={attend}
                ref={champ}
                maxLength={longueurMax(c.apercu)}
                onChange={(e) => editer(c.id, e.target.value)}
                className="min-h-[180px] w-full resize-none rounded-[10px] border-0 bg-c-carte px-3.5 py-3 text-[15px] leading-6 text-c-texte outline-none [html:not(.souris)_&:focus-visible]:shadow-[inset_0_0_0_1px_var(--c-accent)]"
              />
            </>
          )}
        </div>
      )}
      <span role="status" className={souci ? "text-[14px] text-c-texte-2" : "sr-only"}>
        {souci}
      </span>
      {photos ? (
        <PiedPhotos
          photos={photos}
          ordre={ordre}
          changer={(o) => ordonner(c.id, o)}
          modifier={() => {
            if (attend) return;
            ordonner(c.id, ordreDe(photos.liste));
            requestAnimationFrame(() => racine.current?.querySelector<HTMLElement>(".ph.choisie .ph-vue")?.focus({ preventScroll: true }));
          }}
          annuler={() => {
            if (attend) return;
            ordonner(c.id, null);
            requestAnimationFrame(() => modifierBtn.current?.focus());
          }}
          ajouter={() => void valider()}
          ecarterRefusee={() => stable() && void agir("retirer")}
          attend={attend}
          eteinte={eteinte}
          cadenas={c.plancher ? <Cadenas /> : null}
          modifierRef={modifierBtn}
        />
      ) : (
        <div className="flex justify-end gap-2.5 @max-[700px]:mt-auto">
          {edition ? (
            <button
              type="button"
              aria-disabled={attend}
              className={`${BTN2} ${OCCUPE}`}
              onClick={() => {
                if (attend) return;
                editer(c.id, null);
                requestAnimationFrame(() => modifierBtn.current?.focus());
              }}
            >
              {TC.annuler}
            </button>
          ) : (
            corps !== null && (
              <button
                ref={modifierBtn}
                type="button"
                aria-disabled={attend}
                className={`${BTN2} ${OCCUPE}`}
                onClick={() => {
                  if (attend) return;
                  editer(c.id, corps);
                  requestAnimationFrame(() => champ.current?.focus());
                }}
              >
                {TC.modifier}
              </button>
            )
          )}
          <button
            type="button"
            aria-disabled={attend || eteinte}
            className={`${BTN} ${eteinte ? ETEINT : OCCUPE}`}
            // Un mail sans texte ne part pas (en lecture comme en édition).
            disabled={corps !== null && !(edition ? texte : corps).trim()}
            onClick={() => void valider()}
          >
            {c.plancher && <Cadenas />}
            {geste}
          </button>
        </div>
      )}
      {/* « Écarter », jamais « Refuser », qui se lirait « décliner » sur une invitation (Julien, 23.11.2026). Après les boutons
          dans l'ordre du clavier ; absente en modification, où « Annuler » suffit, et pendant l'envoi des photos. */}
      {!edition && !ordre && !part && (
        <button type="button" aria-label={TC.ecarter} title={TC.ecarter} aria-disabled={attend || undefined} className="av-ecarter" onClick={() => stable() && void agir("non")}>
          <IconeClone nom="retirer" className="size-[18px]" />
        </button>
      )}
      <Confirmer question={TC.engagerConfirmer} action={geste} ouvert={confirmer} fermer={() => setConfirmer(false)} faire={() => agir("oui")} />
      <FenetrePreuve
        sous={titre}
        facteurs={facteursLus ?? facteurs}
        ouvert={preuve}
        fermer={() => setPreuve(false)}
        // La preuve faite, le geste repart seul : le bouton poussé était déjà la réponse (comme la toile). Elle vaut 10 minutes
        // pour les autres cartes au plancher (preuveIci).
        fait={() => {
          preuveIci = Date.now();
          void agir("oui", true);
        }}
        secours={false}
        // Un compte sans clé ni application : le code reçu à son courriel, sa seule preuve, vaut au plancher (Q6 de l'audit).
        parCourriel
      />
    </section>
  );
}

/** Le cadenas de la toile (Font Awesome 6 Solid, 18 px, 8 px avant le mot), sur le bouton d'une action au plancher : la preuve d'identité y tient lieu de confirmation. */
function Cadenas() {
  return (
    <svg viewBox="-96 -64 640 640" className="mr-0.5 size-[18px] flex-none" aria-hidden="true" focusable="false">
      <path
        fill="currentColor"
        d="M144 144v48h160v-48c0-44.2-35.8-80-80-80s-80 35.8-80 80m-64 48v-48C80 64.5 144.5 0 224 0s144 64.5 144 144v48h16c35.3 0 64 28.7 64 64v192c0 35.3-28.7 64-64 64H64c-35.3 0-64-28.7-64-64V256c0-35.3 28.7-64 64-64z"
      />
    </svg>
  );
}
