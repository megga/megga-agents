"use client";

import { Dialog } from "@base-ui/react/dialog";
import { useRouter } from "next/navigation";
import { useEffect, useMemo, useRef, useState } from "react";
import { eclater, viser } from "@/lib/clone-cible";
import { dateDe } from "@/lib/clone-fil";
import { genreDe } from "@/lib/clone-pieces";
import { PREMIER, specialiteDe } from "@/lib/clone-agents";
import { couleurDomaine, domaineDe, FICHES, nomDomaine } from "@/lib/clone-marketplace";
import { serveur } from "@/lib/clone-outils";
import { type Paiement, sansForfait } from "@/lib/clone-paiement";
import {
  cheminReglages,
  cleRecentes,
  estCourte,
  garderRecente,
  lignesApplications,
  lignesConversation,
  lignesPortrait,
  lignesReglages,
  lireRecentes,
  morceaux,
  motsDe,
  noteApplication,
  noter,
  plat,
  ranger,
  retirerRecente,
  sansExtension,
  vueSection,
  type LigneApplication,
  type LigneDocument,
  type LigneMessage,
  type LignePortrait,
  type Morceau,
} from "@/lib/clone-recherche";
import { instantEnMots, jourEnMots, quandEnMots, type Routine, routinesVues } from "@/lib/clone-routines";
import { specialiste } from "@/lib/clone-specialistes";
import { type Carte, causeEnMots, estMail, type LigneJournal, phrase, titreDeCarte, serviceDe } from "@/lib/clone-validation";
import { ENTETE_COMPTE } from "@/lib/clone-premiers-pas";
import { TC } from "@/lib/textes-clone";
import { useAgents, VisageAgent } from "./agents";
import { apercuDocument } from "./apercu-document";
import { IconeClone } from "./icones";
import { SECTIONS } from "./sections-reglages";
import { ICONES_SPECIALISTES } from "./icones-specialistes";
import { useProfilClone, VisageClone } from "./mascotte";

// La recherche du logiciel (toile « Logiciel du clone », planche Recherche) : une fenêtre au-dessus des écrans, ouverte par la
// loupe de la barre ou ⌘K / Ctrl+K. Le champ, puis les résultats par sorte, dans l'ordre du logiciel, quelques lignes chacune
// et « Voir les … » ; sans recherche, les dernières recherches, chacune retirable. Les flèches choisissent une ligne, Entrée
// l'ouvre, Échap vide le champ puis ferme. Sur un téléphone (sous 700 px), elle prend l'écran, « Annuler » à côté du champ.
//
// Les sortes portées : les conversations (le clone et ses agents ; un agent ouvre sa fiche, faute de conversation par agent),
// À valider (la carte choisie s'ouvre et ressort), le Journal (une ligne de « Fait » ou une routine de « Prévu » s'ouvre et
// ressort), les Réglages (la section, et la ligne cherchée qui ressort une fois posée ; avec eux, ce que le clone sait du
// titulaire, chaque ligne de son portrait), les Applications (celles de la section Applications des Réglages, qui s'ouvre) et la
// Marketplace (la fiche du spécialiste). À valider, « Fait », « Prévu », le portrait, les comptes, les outils tiers et
// l'abonnement (Forfait et crédits n'est cherché que s'il est au menu des Réglages) sont lus à la première recherche de chaque
// ouverture ; une panne tait leur part, les autres restent. Les messages et les documents sont ceux de la conversation avec le
// clone, telle que son écran la lit en arrivant (ses 50 derniers messages, sans route nouvelle), lue à la première recherche
// d'au moins deux lettres : la bulle choisie y ressort ; un message plus ancien n'est pas cherché, et une recherche choisie
// parmi eux n'est pas gardée dans les recherches récentes. La tâche en cours, que la planche met en tête de
// « Fait », n'y est pas : elle se lit à part et change à chaque instant.

const T = TC.recherche;

type Ligne = {
  cle: string;
  note: number;
  titre: Morceau[];
  sous: Morceau[];
  vis: React.ReactNode;
  /** Une recherche récente : la ligne est simple et se retire. */
  recente?: string;
  aller: Aller;
};
/** Où mène une ligne : lu au clic seulement. */
type Aller =
  | { vers: "clone" }
  | { vers: "agent"; id: number }
  | { vers: "marche"; id: string }
  | { vers: "ecran"; ecran: "a-valider" | "journal" | "conversation"; id: string; chemin: string }
  /** ligne : le texte de la ligne qui ressort, « @compte » pour celle du compte, « @portrait:<genre>-<id> » pour une du portrait. */
  | { vers: "reglages"; chemin: string; ligne: string; repli: string }
  | { vers: "recente"; r: string };
type Service = { nom: string; logo: string | null } | null;
/** Ce que la recherche lit chez le clone à sa première recherche ; null : une panne, la section se tait. */
type Donnees = {
  valider: Carte[] | null;
  journal: LigneJournal[] | null;
  routines: Routine[] | null;
  /** Les lignes du portrait qu'on cherche ; vide en panne. */
  portrait: LignePortrait[];
  /** Les applications de la section Applications : les comptes sans réponse de l'accueil, les outils tiers sans la leur. */
  applications: LigneApplication[];
  comptes: string[];
  forfait: boolean;
  fuseau: string;
  le: number;
};

/** Une lecture qui ne retient pas les autres plus d'une seconde et demie : passé ce temps, elle compte comme une panne. */
const borne = (p: Promise<unknown>): Promise<unknown> => Promise.race([p, new Promise<null>((f) => setTimeout(() => f(null), 1_500))]);

/**
 * Les lectures portent le compte que la recherche montre, donné par la coquille : l'en-tête retenu pour l'onglet n'est posé
 * qu'après les effets de la recherche quand le compte change, et la route refuserait la lecture.
 */
const entete = (compte: string): Record<string, string> => ({ [ENTETE_COMPTE]: compte });

async function lireDonnees(compte: string): Promise<Donnees> {
  const lire = async (u: string): Promise<unknown> => {
    const r = await fetch(u, { cache: "no-store", headers: entete(compte) }).catch(() => null);
    return r?.ok ? r.json().catch(() => null) : null;
  };
  // Les comptes branchés disent le service d'un mail ou d'un événement, comme dans les deux écrans ; une panne les tait.
  // L'abonnement dit si Forfait et crédits est au menu des Réglages ; sans réponse, il n'y est pas (reglages/contenu.tsx).
  const [v, j, r, e, p, o, s] = await Promise.all([
    lire("/api/clone/a-valider"),
    lire("/api/clone/journal"),
    lire("/api/clone/routines"),
    lire("/api/clone/accueil"),
    // Borné comme dans les Réglages (une seconde et demie) : une porte lente sur l'abonnement ne retient pas le reste.
    borne(lire("/api/clone/paiement")),
    // Le portrait aussi : il ne fait que s'ajouter aux Réglages, qui se cherchent sans lui.
    borne(lire("/api/clone/portrait")),
    // Les outils tiers aussi : les boîtes mail et les agendas se cherchent sans eux.
    borne(lire("/api/clone/outils/liste")),
  ]);
  const c = (e as { comptes?: unknown } | null)?.comptes;
  const comptes = Array.isArray(c) ? c.map((x) => (x as { service?: unknown } | null)?.service).filter((x): x is string => typeof x === "string") : [];
  let fuseau = "UTC";
  try {
    fuseau = Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC";
  } catch {
    // le fuseau du navigateur illisible : celui de l'heure universelle
  }
  return {
    valider: Array.isArray(v) ? (v as Carte[]) : null,
    journal: Array.isArray(j) ? (j as LigneJournal[]) : null,
    routines: Array.isArray(r) ? routinesVues(r) : null,
    portrait: o && typeof o === "object" ? lignesPortrait(o) : [],
    applications: lignesApplications(
      Array.isArray(c) ? c.filter((x): x is Record<string, unknown> => !!x && typeof x === "object") : null,
      Array.isArray(s) ? s.map(serveur) : null,
    ),
    comptes,
    forfait: !!p && typeof p === "object" && !sansForfait(p as Paiement),
    fuseau,
    le: Date.now(),
  };
}

/** Ce que la recherche lit de la conversation : null, une panne (ses deux sections se taisent). */
type Conversation = { messages: LigneMessage[]; documents: LigneDocument[] } | null;

/**
 * La conversation telle que son écran la lit en arrivant (la même route, la même page) : la bulle trouvée y sera. Lue à part,
 * et seulement pour une recherche d'au moins deux lettres : la plus lourde des lectures ne retient pas les autres sections,
 * et une recherche d'une lettre ne fait pas déchiffrer cinquante messages.
 */
async function lireConversation(compte: string): Promise<Conversation> {
  const lire = async (): Promise<unknown> => {
    const r = await fetch("/api/clone/conversation", { cache: "no-store", headers: entete(compte) }).catch(() => null);
    return r?.ok ? r.json().catch(() => null) : null;
  };
  // Bornée à cinq secondes : passé ce temps, elle compte comme une panne et « Aucun résultat » peut se dire.
  const j = await Promise.race([lire(), new Promise<null>((f) => setTimeout(() => f(null), 5_000))]);
  const e = (j as { echanges?: unknown } | null)?.echanges;
  return Array.isArray(e) ? lignesConversation(e) : null;
}

/** Chaque élément mis en ligne, sans ceux dont la forme est inattendue (une ligne de moins plutôt qu'un écran qui casse). */
function sur<X, Y>(l: readonly X[] | null, f: (x: X) => Y | null): Y[] {
  return (l ?? []).flatMap((x) => {
    try {
      const y = f(x);
      return y === null ? [] : [y];
    } catch {
      return [];
    }
  });
}

/**
 * Ce qu'une routine dit sous son titre : « Prévu », puis quand ; éteinte, ce que dit sa ligne dans « Prévu » (terminée, en
 * pause, agent supprimé), jamais « Prévu ».
 */
function sousRoutine(r: Routine, fuseau: string, le: number): string {
  if (r.active) return T.prevu(quandEnMots(r.frequence, fuseau, le));
  if (r.etat === "indisponible") return TC.prevu.etats.indisponible;
  if ("une_fois" in r.frequence && r.derniere !== null) return TC.prevu.terminee;
  return TC.prevu.enPause;
}

/** Ce qu'une carte d'À valider dit en plus de son titre, pour la trouver : le service, ce qui l'a provoquée, l'adresse et le sujet d'un mail. */
function resteCarte(c: Carte, service: Service): string {
  const a = c.apercu;
  return [service?.nom ?? "", causeEnMots(c.cause, a) ?? "", estMail(a) ? `${a.a.adresse} ${a.sujet}` : ""].join(" ");
}
type Section = { cle: string; titre: string; lignes: Ligne[]; max: number; plafond: number };

const brut = (t: string): Morceau[] => [{ t, m: false }];

/** L'icône d'une section des Réglages, celle de leur menu. */
const iconeSection = (id: string) => SECTIONS.find((s) => s.id === id)?.icone ?? "reglages";

/**
 * La ligne des Réglages qui ressort (la planche, `versReglages`) : dans la fenêtre des Réglages montrée (Next peut en garder une
 * cachée), la ligne du compte de Général, sinon la première ligne dont le texte commence par celui cherché, sinon la carte du
 * groupe dont le titre le fait (« Abonnement »), sinon la carte titrée ainsi (Compte et sécurité : « Mot de passe »).
 */
function ligneReglages(ligne: string): HTMLElement | null {
  const zone = [...document.querySelectorAll<HTMLElement>("[data-reglages]")].find((z) => z.getClientRects().length > 0);
  if (!zone) return null;
  if (ligne === "@compte") return zone.querySelector<HTMLElement>('[aria-labelledby="g-compte"] .r-ligne');
  // Une ligne du portrait, par son genre et son numéro (lignesPortrait les a vérifiés) : son texte peut en commencer une autre.
  if (ligne.startsWith("@portrait:")) {
    const cible = ligne.slice("@portrait:".length);
    return /^[a-z]+-\d+$/.test(cible) ? zone.querySelector<HTMLElement>(`[data-portrait="${cible}"]`) : null;
  }
  const cible = plat(ligne);
  const commence = (el: Element) => plat(el.textContent ?? "").trim().startsWith(cible);
  for (const el of zone.querySelectorAll<HTMLElement>(".r-ligne")) if (commence(el.querySelector(".r-txt") ?? el)) return el;
  for (const h of zone.querySelectorAll<HTMLElement>("h3")) if (commence(h)) return (h.nextElementSibling as HTMLElement | null) ?? h.parentElement;
  for (const h of zone.querySelectorAll<HTMLElement>("h2")) if (commence(h)) return h.parentElement;
  return null;
}

/**
 * Le focus sur le réglage de la ligne qui ressort, comme les autres écrans le posent sur ce que la recherche vise : une ligne
 * seulement (une carte de repli ressort sans focus, son premier bouton serait un geste qu'on n'a pas cherché), et pas un
 * contrôle du texte de la ligne (« Copier l'adresse » devant « Se déconnecter »).
 */
function focusLigne(el: HTMLElement) {
  if (!el.classList.contains("r-ligne")) return;
  const c = [...el.querySelectorAll<HTMLElement>("button:not([tabindex='-1']), a, input, [role=switch]")].find((x) => !x.closest(".r-txt"));
  c?.focus({ preventScroll: true });
}

/** L'icône 3D d'un spécialiste, par son identifiant de catalogue. */
const icone = (id: string) => {
  const s = specialiste(id);
  return s ? ICONES_SPECIALISTES[s.icone] : undefined;
};

function Texte({ morceaux: l, gras }: { morceaux: Morceau[]; gras: string }) {
  return (
    <>
      {l.map((p, i) =>
        p.m ? (
          <span key={i} className={gras}>
            {p.t}
          </span>
        ) : (
          <span key={i}>{p.t}</span>
        ),
      )}
    </>
  );
}

/**
 * Le logo du service d'une action (la planche, `.rc-vis.logo`) : 22 px dans une tuile de 36 à 10 px de rayon, l'initiale du
 * service sans logo ; sans service connu, la tête du clone, comme une ligne du Journal sans logo dans la planche.
 */
function Tuile({ service }: { service: Service }) {
  const [casse, setCasse] = useState(false);
  if (!service) return <VisageClone className="size-9" />;
  return (
    <span aria-hidden="true" className="grid size-9 flex-none place-items-center overflow-hidden rounded-[10px] bg-[var(--rc-tuile)] text-[14px] font-[600] text-[var(--rc-tuile-texte)]">
      {service.logo && !casse ? (
        // eslint-disable-next-line @next/next/no-img-element -- un logo copié sur notre domaine (public/logos/), petit, sans optimisation à faire
        <img src={service.logo} alt="" referrerPolicy="no-referrer" className="block size-[22px] object-contain" onError={() => setCasse(true)} />
      ) : (
        service.nom.slice(0, 1).toUpperCase()
      )}
    </span>
  );
}

export default function Recherche({ ouverte, fermer, appel, compte, prenom, cloneSeul = false }: {
  ouverte: boolean;
  /** Le compte du titulaire : ses recherches gardées sont rangées sous lui. */
  compte: string;
  /** Le prénom du titulaire : son initiale devant ses messages, comme en bas de la barre. */
  prenom: string;
  /** Le clone de ce compte se supprime seul : la ligne des Réglages le dit. */
  cloneSeul?: boolean;
  fermer: () => void;
  /** Change à chaque demande d'ouverture (⌘K une seconde fois) : le champ reprend le focus et sa recherche est choisie. */
  appel: number;
}) {
  const router = useRouter();
  const { agents, relire, versions, fermerFiche } = useAgents();
  const profil = useProfilClone();
  const [q, setQ] = useState("");
  // La ligne choisie, retenue par sa clé : des résultats arrivés après coup ne la déplacent pas sur une autre.
  const [actif, setActif] = useState<string | null>(null);
  const [voir, setVoir] = useState("");
  // Les recherches récentes, relues à chaque ouverture et après chaque retrait.
  const [recentes, setRecentes] = useState<string[]>([]);
  const champ = useRef<HTMLInputElement>(null);
  const liste = useRef<HTMLDivElement>(null);
  // Partir vers un résultat : le focus ne revient pas à la loupe (la planche, fermer(false)).
  const versResultat = useRef(false);
  // Ce qui avait le focus avant l'ouverture (la loupe) : la fiche d'un agent ouverte depuis la recherche y rendra le focus en
  // se fermant, le champ ayant disparu.
  const avant = useRef<HTMLElement | null>(null);
  const defiler = useRef(false);
  // La ligne des Réglages en train de ressortir : arrêtée par un autre choix, ou quand la recherche disparaît.
  const arreter = useRef<(() => void) | null>(null);
  useEffect(() => () => arreter.current?.(), []);

  // Chaque ouverture repart d'un champ vide, avec les recherches récentes de l'appareil ; la liste des agents est relue si elle
  // manque encore.
  const [ouverteVue, setOuverteVue] = useState(false);
  // À valider, « Fait » et « Prévu », lus une fois par ouverture, à la première recherche ; une réponse arrivée après une
  // autre ouverture est oubliée.
  // Chaque lecture est rangée avec le numéro de l'ouverture (ou du compte) qui l'a demandée : une autre ouverture ne la voit pas.
  const [lu, setDonnees] = useState<{ n: number; d: Donnees } | null>(null);
  // La conversation, lue à la première recherche d'au moins deux lettres de chaque ouverture ; undefined : pas encore lue.
  const [luConversation, setConversation] = useState<{ n: number; c: Conversation } | undefined>(undefined);
  const conversationLue = useRef(0);
  const [ouvertures, setOuvertures] = useState(0);
  const donnees = ouverte && lu?.n === ouvertures ? lu.d : null;
  const conversation = ouverte && luConversation?.n === ouvertures ? luConversation.c : undefined;
  const lue = useRef(0);
  const courante = useRef(0);
  if (ouverte !== ouverteVue) {
    setOuverteVue(ouverte);
    // Fermée, rien de ce qui a été lu ne reste en mémoire.
    setDonnees(null);
    setConversation(undefined);
    if (ouverte) {
      setQ("");
      setActif(null);
      setVoir("");
      setRecentes(lireRecentes(stockage(), cleRecentes(compte)));
      setOuvertures((x) => x + 1);
    }
  }
  useEffect(() => {
    if (ouverte) versResultat.current = false;
  }, [ouverte]);
  // Un autre compte dans l'onglet, la fenêtre ouverte : rien de ce qui a été lu pour le premier ne reste, tout se relit.
  const [compteVu, setCompteVu] = useState(compte);
  if (compte !== compteVu) {
    setCompteVu(compte);
    setDonnees(null);
    setConversation(undefined);
    setQ("");
    setActif(null);
    setVoir("");
    setRecentes(lireRecentes(stockage(), cleRecentes(compte)));
    setOuvertures((x) => x + 1);
  }

  useEffect(() => {
    if (ouverte && agents === null) void relire();
  }, [ouverte, agents, relire]);
  // ⌘K une seconde fois, la fenêtre ouverte : le champ reprend le focus, sa recherche choisie.
  useEffect(() => {
    if (!appel) return;
    const el = champ.current;
    if (!el) return;
    el.focus({ preventScroll: true });
    el.select();
  }, [appel]);

  const mots = useMemo(() => motsDe(q), [q]);
  const chercher = mots.length > 0;
  // Fermée, aucune réponse en route n'est plus gardée.
  useEffect(() => {
    courante.current = ouverte ? ouvertures : -1;
  }, [ouverte, ouvertures]);
  useEffect(() => {
    if (!ouverte || !chercher || lue.current === ouvertures) return;
    lue.current = ouvertures;
    const n = ouvertures;
    void lireDonnees(compte).then((d) => {
      if (courante.current === n) setDonnees({ n, d });
    });
  }, [ouverte, chercher, ouvertures, compte]);
  const longue = chercher && !estCourte(mots);
  useEffect(() => {
    if (!ouverte || !longue || conversationLue.current === ouvertures) return;
    conversationLue.current = ouvertures;
    const n = ouvertures;
    void lireConversation(compte).then((c) => {
      if (courante.current === n) setConversation({ n, c });
    });
  }, [ouverte, longue, ouvertures, compte]);

  const sections = useMemo<Section[]>(() => {
    const out: Section[] = [];
    const ajouter = (cle: string, titre: string, items: Ligne[], max: number, plafond = 200) => {
      const lignes = ranger(items);
      if (lignes.length) out.push({ cle, titre, lignes, max, plafond });
    };
    if (mots.length) {
      // Conversations : le clone, puis ses agents (la planche y met aussi les conversations à plusieurs, que le clone n'a pas).
      const nomClone = profil.nom;
      ajouter(
        "convs",
        TC.conversations,
        [
          {
            cle: "clone",
            note: noter(mots, nomClone, TC.votreClone),
            titre: morceaux(mots, nomClone),
            sous: brut(TC.votreClone),
            vis: <VisageClone className="size-9" />,
            aller: { vers: "clone" },
          },
          ...(agents ?? [])
            .filter((a) => a.id !== PREMIER)
            .map((a) => {
              const role = specialiteDe(a);
              return {
                cle: `agent-${a.id}`,
                note: noter(mots, a.prenom, role),
                titre: morceaux(mots, a.prenom),
                sous: brut(role),
                vis: <VisageAgent agent={a} className="size-9" version={versions[a.id]} />,
                aller: { vers: "agent" as const, id: a.id },
              };
            }),
        ],
        4,
      );
      // Messages : ce qui s'est dit avec le clone, les plus récents d'abord ; pas pour une recherche d'une lettre (la planche,
      // `court`). Un long message commence un peu avant le premier mot trouvé (54 signes, 26 au téléphone).
      const tel = typeof window !== "undefined" && window.matchMedia("(max-width: 700px)").matches;
      const moi = (
        <span aria-hidden="true" className="grid size-9 flex-none place-items-center rounded-[11px] bg-c-texte text-[14px] font-[600] text-c-fond">
          {(prenom.trim()[0] ?? "").toUpperCase()}
        </span>
      );
      ajouter(
        "msgs",
        T.messages,
        estCourte(mots)
          ? []
          : (conversation?.messages ?? [])
              .map((m) => ({
                cle: m.cle,
                note: noter(mots, m.texte, ""),
                titre: morceaux(mots, m.texte, tel ? 26 : 54),
                sous: brut(m.moi ? T.dans(T.vous, nomClone) : nomClone),
                vis: m.moi ? moi : <VisageClone className="size-9" />,
                aller: { vers: "ecran" as const, ecran: "conversation" as const, id: m.cible, chemin: "/clone" },
              }))
              .reverse(),
        3,
      );
      // Documents : ceux que le titulaire a donnés au clone, dans la conversation, les plus récents d'abord (la planche) ; leur
      // miniature dessinée d'après le nom, comme dans le fil. Le genre, qui les a donnés, puis le jour (la planche). Une
      // recherche d'une lettre les trouve quand la conversation a déjà été lue dans cette ouverture.
      if (donnees && conversation) {
        const { fuseau, le } = donnees;
        ajouter(
          "docs",
          T.documents,
          [...conversation.documents].reverse().map((d) => {
            const quand = dateDe(d.le);
            return {
              cle: d.cle,
              note: noter(mots, sansExtension(d.nom), d.nom),
              titre: morceaux(mots, sansExtension(d.nom)),
              sous: brut([genreDe(d.nom), T.vous, ...(quand ? [jourEnMots(quand.getTime(), fuseau, le)] : [])].join(", ")),
              vis: (
                <span aria-hidden="true" className="grid size-9 flex-none place-items-center rounded-[10px] bg-c-creux group-data-[actif]/ligne:bg-c-trait">
                  {/* eslint-disable-next-line @next/next/no-img-element -- une image dessinée sur place, petite, déjà à sa taille */}
                  <img src={apercuDocument({ nom: d.nom })} alt="" draggable={false} className="block size-[26px] rounded-[4px] object-cover shadow-[0_1px_3px_rgba(10,30,70,.14)]" />
                </span>
              ),
              aller: { vers: "ecran" as const, ecran: "conversation" as const, id: d.cible, chemin: "/clone" },
            };
          }),
          3,
        );
      }
      // À valider : ce que le clone a préparé et qui attend l'accord du titulaire, nommé comme dans la liste de l'écran.
      ajouter(
        "valider",
        TC.aValider,
        sur(donnees?.valider ?? null, (c) => {
          if (!Number.isSafeInteger(c.id)) return null;
          const service = serviceDe(c, donnees?.comptes ?? []);
          const titre = titreDeCarte(c);
          return {
            cle: `valider-${c.id}`,
            note: noter(mots, titre, resteCarte(c, service)),
            titre: morceaux(mots, titre),
            sous: brut(service?.nom ?? ""),
            vis: <Tuile service={service} />,
            aller: { vers: "ecran" as const, ecran: "a-valider" as const, id: String(c.id), chemin: "/clone/a-valider" },
          };
        }),
        3,
      );
      // Journal : ce qui est fait (l'heure, comme la ligne de « Fait »), puis ce qui est prévu (« Prévu », et quand).
      if (donnees) {
        const { fuseau, le, comptes } = donnees;
        ajouter(
          "journal",
          TC.journal,
          [
            ...sur(donnees.journal, (l) => {
              if (!Number.isSafeInteger(l.id)) return null;
              const d = dateDe(l.le);
              const titre = phrase(l.apercu);
              const service = serviceDe(l, comptes);
              return {
                cle: `fait-${l.id}`,
                note: noter(mots, titre, `${service?.nom ?? ""} ${causeEnMots(l.cause, l.apercu) ?? ""}`),
                titre: morceaux(mots, titre),
                sous: brut(d ? instantEnMots(d.getTime(), fuseau, le) : ""),
                vis: <Tuile service={service} />,
                aller: { vers: "ecran" as const, ecran: "journal" as const, id: `fait:${l.id}`, chemin: "/clone/journal" },
              };
            }),
            ...sur(donnees.routines, (r) => {
              const agent = r.agent === PREMIER ? null : (agents?.find((x) => x.id === r.agent) ?? null);
              return {
                cle: `prevu-${r.id}`,
                note: noter(mots, r.titre, r.consigne),
                titre: morceaux(mots, r.titre),
                sous: brut(sousRoutine(r, fuseau, le)),
                vis:
                  r.agent === PREMIER ? (
                    <VisageClone className="size-9" />
                  ) : agent ? (
                    <VisageAgent agent={agent} className="size-9" version={versions[agent.id]} />
                  ) : agents === null ? (
                    // La liste des agents encore en route : rien plutôt qu'une tête fausse.
                    <span aria-hidden="true" className="size-9 flex-none" />
                  ) : (
                    // Un agent supprimé : la tête du clone, comme la planche (`A[...] || A.clone`).
                    <VisageClone className="size-9" />
                  ),
                aller: { vers: "ecran" as const, ecran: "journal" as const, id: `prevu:${r.id}`, chemin: "/clone/journal" },
              };
            }),
          ],
          3,
        );
      }
      // Réglages : les sections et les lignes qu'on cherche le plus ; Forfait et crédits une fois l'abonnement lu.
      ajouter(
        "reglages",
        TC.reglages,
        lignesReglages(!!donnees?.forfait, cloneSeul).map((l) => {
          const section = TC.sectionsReglages[l.section] ?? "";
          return {
            cle: `reglages-${l.cle}`,
            note: noter(mots, l.titre, `${l.mots} ${section}`),
            titre: morceaux(mots, l.titre),
            sous: brut(section),
            vis: (
              <span aria-hidden="true" className="grid size-9 flex-none place-items-center rounded-[10px] bg-c-creux text-c-texte-2 group-data-[actif]/ligne:bg-c-trait">
                <IconeClone nom={iconeSection(l.section)} className="size-[22px]" />
              </span>
            ),
            aller: { vers: "reglages" as const, chemin: cheminReglages(l), ligne: l.ligne, repli: l.repli },
          };
        }).concat(
          // Ce que le clone sait du titulaire : la section Portrait, où sa ligne ressort (sans focus : ses boutons sont des gestes).
          (donnees?.portrait ?? []).map((l) => ({
            cle: `portrait-${l.cle}`,
            note: noter(mots, l.titre, l.groupe),
            titre: morceaux(mots, l.titre),
            sous: brut(T.dans(TC.sectionsReglages.portrait ?? "", l.groupe)),
            vis: (
              <span aria-hidden="true" className="grid size-9 flex-none place-items-center rounded-[10px] bg-c-creux text-c-texte-2 group-data-[actif]/ligne:bg-c-trait">
                <IconeClone nom={iconeSection("portrait")} className="size-[22px]" />
              </span>
            ),
            aller: { vers: "reglages" as const, chemin: cheminReglages({ section: "portrait", page: "" }), ligne: `@portrait:${l.cible}`, repli: "" },
          })),
        ),
        3,
      );
      // Applications : celles de la section Applications des Réglages, qui s'ouvre (la planche n'y fait rien ressortir) ; celles
      // qui sont connectées le disent, et passent devant à note égale ; « Voir plus » s'arrête à 60, comme la planche.
      ajouter(
        "apps",
        TC.sectionsReglages.applications ?? "",
        (donnees?.applications ?? []).map((x) => {
          return {
            cle: `apps-${x.cle}`,
            note: noteApplication(mots, x),
            titre: morceaux(mots, x.nom),
            sous: brut(x.connectee ? TC.connectee : ""),
            vis: <Tuile service={{ nom: x.nom, logo: x.logo }} />,
            aller: { vers: "reglages" as const, chemin: cheminReglages({ section: "applications", page: "" }), ligne: "", repli: "" },
          };
        }),
        3,
        60,
      );
      // Marketplace : les spécialistes qu'on peut ajouter ; « Voir plus » s'arrête à 60.
      ajouter(
        "marche",
        TC.marketplace.titre,
        FICHES.map((f) => {
          const k = domaineDe(f.id);
          const src = icone(f.id);
          return {
            cle: `marche-${f.id}`,
            note: noter(mots, f.nom, `${f.phrase} ${nomDomaine(k)}`),
            titre: morceaux(mots, f.nom),
            sous: morceaux(mots, f.phrase),
            vis: (
              <span className="grid size-9 flex-none place-items-center rounded-[10px]" style={{ background: `color-mix(in srgb, ${couleurDomaine(k)} 22%, var(--c-fenetre))` }}>
                {/* eslint-disable-next-line @next/next/no-img-element -- une image fixe, petite, déjà à sa taille */}
                {src && <img src={src} alt="" loading="lazy" decoding="async" draggable={false} className="block size-6 object-contain" />}
              </span>
            ),
            aller: { vers: "marche" as const, id: f.id },
          };
        }),
        3,
        60,
      );
    } else if (recentes.length) {
      out.push({
        cle: "recentes",
        titre: T.recentes,
        max: 5,
        plafond: 5,
        lignes: recentes.map((r) => ({
          cle: `recente-${r}`,
          note: 0,
          titre: brut(r),
          sous: [],
          recente: r,
          vis: (
            <span className="mx-0.5 grid size-8 flex-none place-items-center rounded-[9px] bg-c-creux text-c-texte-2 group-data-[actif]/ligne:bg-c-trait">
              <IconeClone nom="journal" className="size-[18px]" />
            </span>
          ),
          aller: { vers: "recente", r },
        })),
      });
    }
    return out;
  }, [mots, agents, versions, profil.nom, prenom, recentes, donnees, conversation, cloneSeul]);

  // Les lignes montrées, numérotées dans l'ordre de l'écran (les flèches les parcourent toutes, d'une section à l'autre).
  const vues = sections.map((s) => {
    const v = vueSection(s.lignes.length, s.max, s.plafond, voir === s.cle);
    return { ...s, vus: s.lignes.slice(0, v.vus), voirN: v.voir };
  });
  const toutes = vues.flatMap((s) => s.vus);
  const n = toutes.length;
  const a = Math.max(0, toutes.findIndex((l) => l.cle === actif));
  // Rien n'est dit tant qu'À valider, le Journal ou la conversation sont en route : ils peuvent encore trouver quelque chose.
  const aucun = mots.length > 0 && n === 0 && donnees !== null && (!longue || conversation !== undefined);

  useEffect(() => {
    if (!defiler.current) return;
    defiler.current = false;
    liste.current?.querySelector(`#rc-o-${a}`)?.scrollIntoView({ block: "nearest" });
  });

  const ecrire = (v: string) => {
    setQ(v);
    setActif(null);
    setVoir("");
  };
  const reprendre = () => champ.current?.focus({ preventScroll: true });

  /** Ouvrir une ligne : une recherche récente revient dans le champ ; un résultat ferme la fenêtre et mène à son écran. */
  const choisir = (x: Aller) => {
    if (x.vers === "recente") {
      ecrire(x.r);
      reprendre();
      return;
    }
    // Une recherche dans les messages tape souvent un bout de leur contenu (un numéro, un code) : elle n'est pas gardée sur
    // l'appareil (constat de sécurité).
    if (!(x.vers === "ecran" && x.ecran === "conversation")) garderRecente(stockage(), cleRecentes(compte), q);
    versResultat.current = true;
    fermer();
    // Restée ouverte, la fiche d'un agent passerait devant l'écran demandé, inerte sous son voile (garde-fiche.ts).
    fermerFiche();
    if (x.vers === "clone") router.push("/clone");
    // Un agent : sa conversation, comme le clone la sienne (docs/clones-et-agents.md, lot 2).
    else if (x.vers === "agent") router.push(`/clone/agents/${x.id}`);
    else if (x.vers === "ecran") {
      viser({ ecran: x.ecran, id: x.id });
      router.push(x.chemin);
    } else if (x.vers === "reglages") {
      // Les Réglages passent devant l'écran (route interceptée) ; la ligne cherchée ressort une fois posés (la planche, 680 ms),
      // le temps que le serveur rende la section.
      arreter.current?.();
      arreter.current = null;
      router.push(x.chemin);
      if (x.ligne) {
        const { ligne, repli } = x;
        arreter.current = eclater(() => ligneReglages(ligne) ?? (repli ? ligneReglages(repli) : null), 680, focusLigne, 100);
      }
    } else {
      // La fiche a son adresse. Déjà sur la Marketplace, elle s'ouvre par-dessus la liste, dont la famille reste dans l'adresse,
      // sans repasser par le serveur (Next suit history.pushState) ; la fermer y revient (`fiche` : marketplace/ecran.tsx).
      const ici = window.location.pathname === "/clone/marketplace";
      const p = new URLSearchParams(ici ? window.location.search : "");
      p.set("fiche", x.id);
      if (ici) window.history.pushState({ fiche: true }, "", `/clone/marketplace?${p}`);
      else router.push(`/clone/marketplace?${p}`);
    }
  };

  const touche = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === "ArrowDown" || e.key === "ArrowUp") {
      e.preventDefault();
      if (!n) return;
      defiler.current = true;
      setActif(toutes[e.key === "ArrowDown" ? (a + 1) % n : (a - 1 + n) % n]?.cle ?? null);
    } else if (e.key === "Enter") {
      e.preventDefault();
      if (!n || e.nativeEvent.isComposing) return;
      const l = toutes[a];
      if (l) choisir(l.aller);
    }
  };

  let k = 0;
  return (
    <Dialog.Root
      open={ouverte}
      onOpenChange={(o, d) => {
        if (o) return;
        // Échap vide d'abord le champ ; une seconde fois, il ferme (la planche).
        if (d.reason === "escape-key" && q) {
          d.cancel();
          ecrire("");
          reprendre();
          return;
        }
        fermer();
      }}
    >
      <Dialog.Portal>
        <Dialog.Backdrop className="fixed inset-0 z-[60] bg-[var(--c-voile)] transition-opacity duration-200 ease-[ease] data-ending-style:opacity-0 data-ending-style:duration-160 data-starting-style:opacity-0 max-[700px]:bg-c-fond motion-reduce:transition-none" />
        <Dialog.Popup
          aria-label={T.chercher}
          data-recherche=""
          initialFocus={() => {
            // Le focus est encore hors de la fenêtre : il est lu avant que le champ le prenne.
            const el = document.activeElement;
            avant.current = el instanceof HTMLElement && el !== document.body ? el : null;
            return champ.current;
          }}
          finalFocus={() => !versResultat.current}
          className="logiciel-clone fixed top-[max(48px,11vh)] left-1/2 z-[60] flex max-h-[calc(100%-max(48px,11vh)-32px)] w-[min(640px,calc(100%-32px))] -translate-x-1/2 flex-col overflow-hidden rounded-[22px] bg-c-fenetre max-[700px]:bg-c-fond text-[15px] leading-6 text-c-texte-2 antialiased outline-none transition-[opacity,translate,scale] duration-240 ease-[cubic-bezier(.22,1,.36,1)] data-ending-style:-translate-y-1 data-ending-style:scale-[.99] data-ending-style:opacity-0 data-ending-style:duration-160 data-ending-style:ease-[ease] data-starting-style:-translate-y-2 data-starting-style:scale-[.985] data-starting-style:opacity-0 max-[700px]:top-0 max-[700px]:left-0 max-[700px]:h-full max-[700px]:max-h-none max-[700px]:w-full max-[700px]:translate-x-0 max-[700px]:rounded-none max-[700px]:data-ending-style:translate-y-1.5 max-[700px]:data-ending-style:scale-100 max-[700px]:data-starting-style:translate-y-2.5 max-[700px]:data-starting-style:scale-100 motion-reduce:transition-none"
        >
          <div className="flex flex-none items-center gap-2.5 px-3 pt-3 pb-1.5 max-[700px]:pt-3 max-[700px]:pr-3 max-[700px]:pb-2 max-[700px]:pl-4">
            <div className="relative min-w-0 flex-1">
              <IconeClone nom="chercher" className="pointer-events-none absolute top-1/2 left-4 -mt-2.5 size-5 text-c-texte-3 max-[700px]:left-3.5" />
              <label className="sr-only" htmlFor="rc-q">
                {T.champ}
              </label>
              <input
                ref={champ}
                id="rc-q"
                type="text"
                autoComplete="off"
                autoCorrect="off"
                spellCheck={false}
                enterKeyHint="search"
                placeholder={T.chercher}
                role="combobox"
                aria-autocomplete="list"
                aria-controls="rc-liste"
                aria-expanded={n > 0}
                aria-activedescendant={n > 0 ? `rc-o-${a}` : undefined}
                value={q}
                onChange={(e) => ecrire(e.target.value)}
                onKeyDown={touche}
                className="h-[52px] w-full appearance-none rounded-[26px] border-0 bg-c-creux px-12 font-[inherit] text-[16px] text-c-texte outline-none placeholder:text-c-texte-3 max-[700px]:h-[46px] max-[700px]:bg-transparent max-[700px]:px-11"
              />
              {q && (
                <button
                  type="button"
                  aria-label={T.effacer}
                  onClick={() => {
                    ecrire("");
                    reprendre();
                  }}
                  className="absolute top-1/2 right-2.5 -mt-4 grid size-8 place-items-center rounded-full border-0 bg-transparent p-0 text-c-texte-3 hover:bg-c-piste hover:text-c-texte focus-visible:outline-1 focus-visible:outline-offset-2 focus-visible:outline-c-accent focus-visible:outline-solid"
                >
                  <IconeClone nom="retirer" className="size-4" />
                </button>
              )}
            </div>
            <button
              type="button"
              onClick={fermer}
              className="hidden h-11 flex-none border-0 bg-transparent px-1.5 text-[15px] font-medium text-c-texte focus-visible:outline-1 focus-visible:outline-offset-2 focus-visible:outline-c-accent focus-visible:outline-solid max-[700px]:block"
            >
              {T.annuler}
            </button>
          </div>
          {n > 0 && (
            <div
              ref={liste}
              id="rc-liste"
              role="listbox"
              aria-label={T.resultats}
              className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-2.5 pt-1 pb-2.5 [scrollbar-width:none] max-[700px]:px-1.5 max-[700px]:pt-0 max-[700px]:pb-4 [&::-webkit-scrollbar]:hidden"
            >
              {vues.map((s) => (
                <div key={s.cle} role="group" aria-label={s.titre} className="flex flex-col gap-0.5 pt-1.5 [&+&]:pt-2.5">
                  <p aria-hidden="true" className="m-0 px-3 py-1 text-[12.5px] leading-[18px] font-medium text-c-texte-3">
                    {s.titre}
                  </p>
                  {s.vus.map((l) => {
                    const i = k++;
                    const on = i === a;
                    return (
                      <div key={l.cle} className="group/el relative">
                        <div
                          id={`rc-o-${i}`}
                          role="option"
                          aria-selected={on}
                          data-actif={on || undefined}
                          onClick={() => choisir(l.aller)}
                          onPointerMove={() => {
                            if (!on) setActif(l.cle);
                          }}
                          className={`group/ligne flex cursor-pointer items-center gap-3 rounded-[14px] px-3 text-c-texte [-webkit-tap-highlight-color:transparent] pr-12 [--rc-sous:var(--c-fenetre)] data-actif:bg-c-survol-menu data-actif:[--rc-sous:var(--c-survol-menu)] max-[700px]:min-h-[60px] max-[700px]:[--rc-sous:var(--c-fond)] max-[700px]:data-actif:bg-c-carte max-[700px]:data-actif:[--rc-sous:var(--c-carte)] ${l.recente ? "min-h-11 py-1.5" : "min-h-14 py-2"}`}
                        >
                          {l.vis}
                          <span className="flex min-w-0 flex-1 flex-col">
                            <span className={`truncate text-[14.5px] leading-5 text-c-texte ${l.recente ? "font-normal" : "font-medium"}`}>
                              <Texte morceaux={l.titre} gras="rounded-[4px] bg-[color-mix(in_srgb,var(--c-accent)_12%,var(--rc-sous))] font-[600] text-c-texte [box-decoration-break:clone]" />
                            </span>
                            {l.sous.some((p) => p.t) && (
                              <span className="truncate text-[12.5px] leading-[18px] text-c-texte-2">
                                <Texte morceaux={l.sous} gras="font-[600] text-c-texte" />
                              </span>
                            )}
                          </span>
                        </div>
                        {l.recente !== undefined && (
                          <button
                            type="button"
                            aria-label={T.retirer(l.recente)}
                            onClick={(e) => {
                              e.stopPropagation();
                              retirerRecente(stockage(), cleRecentes(compte), l.recente!);
                              setRecentes(lireRecentes(stockage(), cleRecentes(compte)));
                              setActif(null);
                              reprendre();
                            }}
                            className="absolute top-1/2 right-3 -mt-[15px] grid size-[30px] place-items-center rounded-full border-0 bg-transparent p-0 text-c-texte-3 opacity-0 transition-opacity duration-150 ease-[ease] group-hover/el:opacity-100 hover:bg-c-piste [@media(hover:none)]:opacity-100 hover:text-c-texte focus-visible:opacity-100 focus-visible:outline-1 focus-visible:outline-offset-2 focus-visible:outline-c-accent focus-visible:outline-solid"
                          >
                            <IconeClone nom="retirer" className="size-3.5" />
                          </button>
                        )}
                      </div>
                    );
                  })}
                  {s.voirN !== null && (
                    <button
                      type="button"
                      onClick={() => {
                        setVoir(s.cle);
                        reprendre();
                      }}
                      className="mb-0.5 ml-1.5 inline-flex h-[34px] items-center gap-0.5 self-start rounded-[10px] border-0 bg-transparent pr-2 pl-2.5 text-[13px] font-medium text-c-texte-2 hover:bg-c-survol hover:text-c-texte focus-visible:outline-1 focus-visible:outline-offset-2 focus-visible:outline-c-accent focus-visible:outline-solid"
                    >
                      {s.voirN === "plus" ? T.voirPlus : T.voirLes(s.voirN)}
                      <IconeClone nom="chevronDroite" className="size-3.5" />
                    </button>
                  )}
                </div>
              ))}
            </div>
          )}
          {aucun && (
            <p role="status" className="m-0 px-4 pt-3.5 pb-[22px] text-center text-[14px] leading-5 text-c-texte-3">
              {T.aucun}
            </p>
          )}
        </Dialog.Popup>
      </Dialog.Portal>
    </Dialog.Root>
  );
}

/** Le stockage de l'appareil, ou rien s'il est refusé. */
function stockage(): Storage | null {
  try {
    return localStorage;
  } catch {
    return null;
  }
}
