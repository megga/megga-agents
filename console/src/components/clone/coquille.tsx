"use client";

import Link from "next/link";
import { usePathname, useRouter, useSelectedLayoutSegment } from "next/navigation";
import { createContext, lazy, Suspense, useCallback, useContext, useEffect, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import { useRelecture } from "@/app/clone/(logiciel)/gestes";
import { FournirHabitsCompte } from "@/components/compte/habits";
import { oublierPremiersPas, type Profil } from "@/lib/clone-premiers-pas";
import { type AgentVu, estConversation, PREMIER, specialiteDe } from "@/lib/clone-agents";
import { enPauseDansLaBarre } from "@/lib/clone-pause";
import { cleRecentes, oublierRecentes } from "@/lib/clone-recherche";
import { lignesDuRail } from "@/lib/clone-menu";
import type { Carte } from "@/lib/clone-validation";
import { TC } from "@/lib/textes-clone";
import { retenirPrenom } from "./a-bientot";
import { FournirAgents, useAgents, VisageAgent } from "./agents";
import { CompteOnglet, retenirCompteOnglet } from "./compte-onglet";
import { FicheAgent } from "./fiche-agent";
import { CompterFournisseur, departDePastille, NombreFournisseur } from "./pastille-conv";
import { useEcouterDepartReglages } from "./depart-reglages";
import { AvisHorsLigne, oublierBrouillons, SessionExpiree } from "./etats";
import { IconeClone, type NomIconeClone } from "./icones";
import { type Ouverture, useMenuContexte } from "./menu-contexte";
import { FournirProfil, VisageClone } from "./mascotte";
import { changerTheme, reprendreThemeAuCompte, useSombreEffectif } from "./preferences";
import { OuReglages } from "./reglages";
import { HABITS_COMPTE } from "./styles";
import { oublierSupportDesAutres } from "./support-en-ligne";

// La coquille du logiciel du titulaire (toile « Logiciel du clone », Rail et barre du bas ; lot 5 de l'audit). Sur ordinateur,
// la barre de gauche : les raccourcis (À valider avec son nombre, Journal, Apprendre, Marketplace), le clone, puis le titulaire en bas, qui
// ouvre ses réglages ; elle se rabat. Sous 700 de large (le cadre, @container), la barre du bas : Conversations, À valider,
// Journal, Apprendre ; Conversations montre la liste (la barre elle-même), où sont le clone, ses agents et le titulaire. Le
// « + » crée un agent (lot A du multi-agents) ; un clic sur un agent ouvre sa conversation, et sa fiche s'ouvre de sa pastille
// ou de son menu. Le clone est un agent, le premier de la barre (docs/clones-et-agents.md, règle 1) : la ligne qui dit le
// métier des autres dit pour lui « Votre clone ». En bas, à gauche de l'engrenage, le
// thème : le clair passe en Graphite et Graphite revient au clair. La loupe, en tête de la barre, ouvre la recherche, comme
// ⌘K ou Ctrl+K partout dans le logiciel (recherche.tsx). Le clic droit sur le clone ou un agent, ou l'appui long au
// téléphone, ouvre son menu (MenuRail). Ce qui n'a pas encore de moteur (
// les épinglés et les groupes, la photo du titulaire) n'y est pas (Q10) :
// un bouton sans suite ou un lien vers une adresse qui n'existe pas vaudrait moins que son absence.

type Raccourci = { href: string; nom: string; icone: NomIconeClone };
const RACCOURCIS: Raccourci[] = [
  { href: "/clone/a-valider", nom: TC.aValider, icone: "aValider" },
  { href: "/clone/journal", nom: TC.journal, icone: "journal" },
  { href: "/clone/apprendre", nom: TC.apprendre.titre, icone: "apprendre" },
];

/** Téléphone : montrer la liste (la conversation l'ouvre depuis son en-tête, comme la toile). */
const ListeContexte = createContext<() => void>(() => {});
export const useOuvrirListe = () => useContext(ListeContexte);

/**
 * À valider : la dernière file lue, la même pour la barre et pour l'écran. Le contexte donne de quoi la suivre et la relire,
 * jamais la file : sa valeur reste stable (voir `ouvrirListe`).
 */
type FileAValider = { derniere: () => Carte[] | null; suivre: (f: () => void) => () => void; relire: () => Promise<void> };
const FileContexte = createContext<FileAValider>({ derniere: () => null, suivre: () => () => {}, relire: async () => {} });
/**
 * La liste de l'écran À valider, et de quoi la relire : la dernière file lue depuis que l'écran existe (Next le garde, caché,
 * d'une visite à l'autre), sinon `initial`, celle de sa page, en attendant la lecture de l'arrivée.
 */
export function useFileAValider(initial: Carte[]): [Carte[], () => Promise<void>] {
  const { derniere, suivre, relire } = useContext(FileContexte);
  const lue = useSyncExternalStore(suivre, derniere, () => null);
  const [avant] = useState(lue);
  return [lue && lue !== avant ? lue : initial, relire];
}

/** La fenêtre « Nouvel agent », chargée à sa première ouverture (le catalogue des spécialistes et ses icônes avec elle). */
const NouvelAgent = lazy(() => import("./nouvel-agent"));
/** La recherche, chargée à sa première ouverture (le catalogue de la Marketplace et ses icônes avec elle). */
const chargerRecherche = () => import("./recherche");
const Recherche = lazy(chargerRecherche);
/** La loupe survolée ou atteinte au clavier : la recherche se charge déjà, pour que les premières lettres tapées arrivent. */
const precharger = () => void chargerRecherche().catch(() => {});

/**
 * La recherche du logiciel : ouverte par la loupe ou ⌘K / Ctrl+K (la toile, Logiciel : `cle`). Le raccourci ne l'ouvre pas
 * par-dessus une autre fenêtre (les Réglages, « Nouvel agent », une confirmation) : Base UI y garde le focus, la recherche
 * resterait inatteignable derrière.
 */
function useRecherche() {
  const [ouverte, setOuverte] = useState(false);
  const [montee, setMontee] = useState(false);
  const [appel, setAppel] = useState(0);
  const ouverteRef = useRef(false);
  const ouvrir = useCallback(() => {
    setMontee(true);
    if (ouverteRef.current) setAppel((n) => n + 1);
    ouverteRef.current = true;
    setOuverte(true);
  }, []);
  const fermer = useCallback(() => {
    ouverteRef.current = false;
    setOuverte(false);
  }, []);
  useEffect(() => {
    const cle = (e: KeyboardEvent) => {
      if (!(e.metaKey || e.ctrlKey) || e.altKey || e.shiftKey || (e.key !== "k" && e.key !== "K")) return;
      // La touche gardée enfoncée n'ouvre rien de plus, et ne repart pas au navigateur (sa barre d'adresse).
      if (e.repeat) {
        e.preventDefault();
        return;
      }
      // Base UI ne pose pas aria-modal : toute fenêtre ouverte compte, sauf la recherche, une fenêtre qui se referme et une
      // fenêtre cachée (les Réglages fermés, que Next garde dans la page sans les montrer).
      const autres = document.querySelectorAll('[role="dialog"]:not([data-recherche]):not([data-ending-style]), [role="alertdialog"]:not([data-ending-style])');
      if ([...autres].some((el) => el.getClientRects().length > 0)) return;
      e.preventDefault();
      ouvrir();
    };
    window.addEventListener("keydown", cle);
    return () => window.removeEventListener("keydown", cle);
  }, [ouvrir]);
  return { ouverte, montee, appel, ouvrir, fermer };
}

/** La palette du logiciel et Poppins aussi pour ce qui s'ouvre hors de la coquille (fenêtres, listes), tant qu'elle est ouverte. */
function ActiverLogiciel({ classes }: { classes: string }) {
  useEffect(() => {
    const racine = document.documentElement;
    const ajoutees = ["logiciel-actif", ...classes.split(/\s+/).filter(Boolean)];
    racine.classList.add(...ajoutees);
    return () => racine.classList.remove(...ajoutees);
  }, [classes]);
  return null;
}

/** La barre rabattue ou non, gardée sur l'appareil (comme la toile, « clone-barre ») ; en mémoire si le stockage est refusé. */
const ABONNES = new Set<() => void>();
let barreEnMemoire: boolean | null = null;
function barreRabattue(): boolean {
  if (barreEnMemoire !== null) return barreEnMemoire;
  try {
    return localStorage.getItem("clone-barre") === "repliee";
  } catch {
    return false;
  }
}
function suivreBarre(f: () => void) {
  ABONNES.add(f);
  window.addEventListener("storage", f);
  return () => {
    ABONNES.delete(f);
    window.removeEventListener("storage", f);
  };
}
function rabattreBarre(r: boolean) {
  barreEnMemoire = r;
  try {
    localStorage.setItem("clone-barre", r ? "repliee" : "ouverte");
  } catch {
    // le choix vaut pour cette page seulement
  }
  ABONNES.forEach((f) => f());
}

/**
 * Le nombre de propositions qui attendent l'accord du titulaire (encore ouvertes), et leur file, relus ensemble : à chaque
 * écran, et quand l'écran À valider le demande (après une décision). Rien tant qu'il est inconnu.
 */
function useAValider(chemin: string): [number | null, FileAValider] {
  const [n, setN] = useState<number | null>(null);
  const lue = useRef<Carte[] | null>(null);
  const abonnes = useRef(new Set<() => void>());
  const recevoir = useCallback((file: Carte[]) => {
    lue.current = file;
    setN(file.filter((c) => !c.expire || Date.parse(c.expire) > Date.now()).length);
    abonnes.current.forEach((f) => f());
  }, []);
  const relire = useRelecture("/api/clone/a-valider", recevoir);
  useEffect(() => {
    // La lecture demandée pour un écran ne vaut plus une fois qu'on l'a quitté : la page suivante a pu apporter une file plus récente.
    let vivant = true;
    void relire(() => vivant);
    return () => {
      vivant = false;
    };
  }, [chemin, relire]);
  const file = useMemo<FileAValider>(
    () => ({
      derniere: () => lue.current,
      suivre: (f) => {
        abonnes.current.add(f);
        return () => void abonnes.current.delete(f);
      },
      relire,
    }),
    [relire],
  );
  return [n, file];
}

export function Coquille({
  prenom,
  utilisateur,
  profil,
  police,
  reglages,
  entreprise = null,
  cloneSeul = false,
  children,
}: {
  /** L'espace de son entreprise, s'il en a un (lib/deux-espaces.ts) : un lien de la barre y mène. */
  entreprise?: string | null;
  /** Le clone de ce compte se supprime seul (lib/clone.ts, aUnePlaceEnCours). */
  cloneSeul?: boolean;
  /** Le titulaire, en bas de la barre : il ouvre ses Réglages. */
  prenom: string;
  /** Son compte : les réponses d'onboarding d'un autre compte ne restent pas dans ce navigateur. */
  utilisateur: string;
  /** Son clone, choisi à l'onboarding : une valeur venue du serveur, stable d'un rendu à l'autre. */
  profil: Profil;
  /** Les classes de la police (Poppins), posées aussi sur html pour les fenêtres. */
  police: string;
  /** Les Réglages ouverts par-dessus l'écran en cours (route interceptée), sinon rien. */
  reglages: React.ReactNode;
  children: React.ReactNode;
}) {
  const chemin = usePathname();
  // Le prénom de « À bientôt », l'écran qui suit la déconnexion ou la suppression du compte.
  useEffect(() => retenirPrenom(prenom), [prenom]);
  // Un autre compte connecté avant sur ce navigateur : rien de ses réponses d'onboarding ne reste (lot 6), même si celui-ci
  // n'ouvre jamais l'onboarding.
  useEffect(() => {
    try {
      oublierPremiersPas(localStorage, utilisateur);
      oublierRecentes(localStorage, cleRecentes(utilisateur));
    } catch {
      // le stockage refusé : rien n'y est gardé
    }
    // Ni de ses brouillons, ni de ce qu'il remettait au clone (etats.tsx), ni de son support : sa session a pu expirer dans cet onglet resté
    // ouvert, sans passer par la déconnexion. Les siens restent (un rechargement, une session rouverte).
    try {
      oublierBrouillons(sessionStorage, utilisateur);
    } catch {
      // le stockage refusé
    }
    oublierSupportDesAutres(utilisateur);
  }, [utilisateur]);
  // Les gestes de l'onglet portent son compte : une route ne sert jamais celui d'un autre (compte-onglet.ts). Dit avant les
  // effets des écrans, dont les premières lectures le portent déjà ; oublié quand le logiciel se démonte ou se cache.
  useLayoutEffect(() => retenirCompteOnglet(utilisateur), [utilisateur]);
  // Le thème choisi sur cet appareil avant que le compte le garde passe au compte, une fois (les e-mails le suivent).
  useEffect(() => void reprendreThemeAuCompte(utilisateur), [utilisateur]);
  // Les Réglages grandissent depuis le lien cliqué (depart-reglages.ts).
  useEcouterDepartReglages();
  // Les Réglages ouverts par leur adresse sont l'écran lui-même ; ouverts par-dessus un écran, ils sont dans leur case.
  const segment = useSelectedLayoutSegment();
  const reglagesEnPage = segment === "reglages";
  // L'écran est la conversation, même sous les Réglages ouverts par-dessus (l'adresse change, l'écran reste) : son bandeau
  // unique est à elle, la coquille ne pose pas le sien.
  // Celle d'un agent (segment « agents ») porte le sien de même.
  const conversationAffichee = segment === null || segment === "agents";
  const router = useRouter();
  const [nombre, file] = useAValider(chemin);
  // Téléphone : la liste (la barre en plein écran) à la place de l'écran ; elle se referme dès qu'on va ailleurs.
  const [liste, setListe] = useState(false);
  // Une valeur stable : une nouvelle à chaque rendu (le compte d'À valider qui arrive) obligerait React à refaire côté
  // navigateur l'écran encore en chargement (loading.tsx), et le contenu venu ensuite du serveur resterait caché dans la page.
  const ouvrirListe = useCallback(() => setListe(true), []);
  const fermerListe = useCallback(() => setListe(false), []);
  const [cheminVu, setCheminVu] = useState(chemin);
  if (chemin !== cheminVu) {
    setCheminVu(chemin);
    if (chemin !== "/clone") setListe(false);
  }
  const repliee = useSyncExternalStore(suivreBarre, barreRabattue, () => false);
  const replier = () => rabattreBarre(!repliee);
  // La conversation du clone, ou celle d'un agent : la barre du bas les réunit sous « Conversations ».
  const surClone = chemin === "/clone";
  const surConversation = estConversation(chemin);
  const surMarketplace = chemin === "/clone/marketplace" || chemin.startsWith("/clone/marketplace/");
  // Combien de pastilles de conversation sont montées : la fiche s'en sert pour savoir si elle doit écrire son nom.
  // Le compte n'enveloppe que la fiche ; le compteur, lui, est stable et peut envelopper l'écran (voir pastille-conv.ts).
  const [pastilles, compterPastilles] = useState(0);
  const nb = nombre ? String(nombre) : null;
  const recherche = useRecherche();

  return (
    <CompteOnglet.Provider value={utilisateur}>
    <FournirProfil value={profil}>
    <FournirHabitsCompte habits={HABITS_COMPTE}>
      <ListeContexte.Provider value={ouvrirListe}>
      <FileContexte.Provider value={file}>
      <FournirAgents avantFiche={fermerListe}>
        <div className={`logiciel-clone ${police} @container relative h-dvh overflow-hidden bg-c-fond text-c-texte-2 antialiased`}>
          <ActiverLogiciel classes={police} />
          <div className="flex h-full @max-[700px]:flex-col">
            <nav
              aria-label={TC.vosAgents}
              data-repliee={repliee || undefined}
              className={`group/barre flex h-full w-[272px] flex-none flex-col bg-c-barre text-[14px] leading-5 transition-[width] duration-250 ease-[cubic-bezier(.22,1,.36,1)] data-repliee:w-[72px] @max-[700px]:w-full @max-[700px]:data-repliee:w-full ${liste ? "@max-[700px]:min-h-0 @max-[700px]:flex-1" : "@max-[700px]:hidden"}`}
            >
              <div className="flex min-h-0 flex-1 flex-col gap-0.5 overflow-y-auto px-2.5 pt-3.5 pb-2.5 [scrollbar-width:none] group-data-repliee/barre:items-center group-data-repliee/barre:px-2 @max-[700px]:group-data-repliee/barre:items-stretch @max-[700px]:group-data-repliee/barre:px-2.5">
                <div className="flex gap-1.5 px-1 pb-2.5 group-data-repliee/barre:flex-col group-data-repliee/barre:px-0 @max-[700px]:pt-1 @max-[700px]:group-data-repliee/barre:flex-row @max-[700px]:group-data-repliee/barre:px-1">
                  <button
                    type="button"
                    onClick={recherche.ouvrir}
                    onPointerEnter={precharger}
                    onFocus={precharger}
                    aria-label={TC.recherche.chercher}
                    aria-keyshortcuts="Meta+K Control+K"
                    data-loupe=""
                    className={OUTIL}
                  >
                    <IconeClone nom="chercher" />
                  </button>
                  <BoutonNouvelAgent />
                  <button
                    type="button"
                    onClick={replier}
                    aria-label={repliee ? TC.ouvrirBarre : TC.rabattreBarre}
                    aria-expanded={!repliee}
                    className="ml-auto grid size-10 place-items-center rounded-[12px] text-c-texte-2 hover:bg-c-eleve hover:text-c-texte group-data-repliee/barre:order-first group-data-repliee/barre:ml-0 @max-[700px]:hidden"
                  >
                    <IconeClone nom={repliee ? "chevronDroite" : "chevronGauche"} className="size-[18px]" />
                  </button>
                </div>
                {RACCOURCIS.map((r) => {
                  const actif = chemin === r.href || chemin.startsWith(`${r.href}/`);
                  return (
                    <Link
                      key={r.href}
                      href={r.href}
                      aria-current={actif ? "page" : undefined}
                      className={`flex h-10 flex-none items-center gap-3 rounded-[10px] px-3 text-[14px] font-medium no-underline group-data-repliee/barre:size-11 group-data-repliee/barre:justify-center group-data-repliee/barre:gap-0 group-data-repliee/barre:px-0 group-data-repliee/barre:text-[0px] @max-[700px]:hidden ${actif ? "bg-c-choisi text-c-texte" : "text-c-texte-2 hover:bg-c-eleve hover:text-c-texte"}`}
                    >
                      <IconeClone nom={r.icone} />
                      {r.nom}
                      {r.icone === "aValider" && nb && <span className={`ml-auto group-data-repliee/barre:hidden ${actif ? "text-c-texte" : "text-c-texte-2"}`}>{nb}</span>}
                    </Link>
                  );
                })}
                {/* La Marketplace (la toile, Rail, .b-rac.b-marche) : sous les raccourcis, et seule à rester dans la liste du
                    téléphone ; la barre du bas ne la porte pas. */}
                <Link
                  href="/clone/marketplace"
                  aria-current={surMarketplace ? "page" : undefined}
                  className={`flex h-10 flex-none items-center gap-3 rounded-[10px] px-3 text-[14px] font-medium no-underline group-data-repliee/barre:size-11 group-data-repliee/barre:justify-center group-data-repliee/barre:gap-0 group-data-repliee/barre:px-0 group-data-repliee/barre:text-[0px] @max-[700px]:group-data-repliee/barre:h-10 @max-[700px]:group-data-repliee/barre:w-auto @max-[700px]:group-data-repliee/barre:justify-start @max-[700px]:group-data-repliee/barre:gap-3 @max-[700px]:group-data-repliee/barre:px-3 @max-[700px]:group-data-repliee/barre:text-[14px] ${surMarketplace ? "bg-c-choisi text-c-texte" : "text-c-texte-2 hover:bg-c-eleve hover:text-c-texte"}`}
                >
                  <IconeClone nom="marketplace" />
                  {TC.marketplace.titre}
                </Link>
                {/* Un compte, deux espaces (docs/clones-et-agents.md, règle 7) : pour qui a aussi l'agent de son entreprise, le
                    lien vers cet espace, sous la Marketplace et comme elle dans la liste du téléphone. Une navigation
                    entière : l'espace de l'entreprise a sa propre mise en page, et sa propre garde. */}
                {entreprise && (
                  <a
                    href={entreprise}
                    className="flex h-10 flex-none items-center gap-3 rounded-[10px] px-3 text-[14px] font-medium text-c-texte-2 no-underline hover:bg-c-eleve hover:text-c-texte group-data-repliee/barre:size-11 group-data-repliee/barre:justify-center group-data-repliee/barre:gap-0 group-data-repliee/barre:px-0 group-data-repliee/barre:text-[0px] @max-[700px]:group-data-repliee/barre:h-10 @max-[700px]:group-data-repliee/barre:w-auto @max-[700px]:group-data-repliee/barre:justify-start @max-[700px]:group-data-repliee/barre:gap-3 @max-[700px]:group-data-repliee/barre:px-3 @max-[700px]:group-data-repliee/barre:text-[14px]"
                  >
                    <IconeClone nom="entreprise" />
                    {TC.votreEntreprise}
                  </a>
                )}
                <div className="h-3 flex-none @max-[700px]:hidden" />
                <AgentsDuRail conversation={surClone} chemin={chemin} nom={profil.nom} fermerListe={() => setListe(false)} />
              </div>
              <div className="group/bas relative flex-none px-2.5 pt-2 pb-3 group-data-repliee/barre:p-2 @max-[700px]:group-data-repliee/barre:px-2.5 @max-[700px]:group-data-repliee/barre:pb-3">
                <Link
                  href="/clone/reglages"
                  aria-label={`${prenom}, ${TC.reglages}`}
                  aria-current={chemin.startsWith("/clone/reglages") ? "page" : undefined}
                  className={`${MOI} ${
                    chemin.startsWith("/clone/reglages")
                      ? "bg-c-choisi"
                      : "bg-transparent hover:bg-c-eleve group-has-[.theme-clone:hover]/bas:bg-c-eleve"
                  }`}
                >
                  <CarteMoi prenom={prenom} />
                </Link>
                <BoutonTheme />
              </div>
            </nav>
            {/* Avant l'écran : ses requêtes du premier rendu sont déjà surveillées (les effets passent dans cet ordre). */}
            <SessionExpiree />
            <main className={`relative flex min-h-0 min-w-0 flex-1 flex-col ${liste ? "@max-[700px]:hidden" : ""}`}>
              {/* Sur la conversation, « Hors ligne » est le dernier des avis de son bandeau unique, après l'en-tête (la page). */}
              {!conversationAffichee && <AvisHorsLigne />}
              <CompterFournisseur value={compterPastilles}>
              {/*
                L'écran et la fiche dans le même cadre, posé SOUS le bandeau. La fiche est placée en absolu et son
                origine verticale est mesurée une fois, à l'ouverture : si le bandeau paraît ou s'efface pendant ce
                temps, tout ce qui est en dessous descend ou remonte de sa hauteur. Dans ce cadre, l'en-tête et la fiche
                bougent ensemble, donc la mesure reste juste. (Sans lui, la pastille descendait seule et se posait au
                milieu de la fiche, la bande que celle-ci réserve en haut restant vide.)
              */}
              <div data-zone-ecran className="relative flex min-h-0 min-w-0 flex-1 flex-col">
                {/* L'en-tête de la conversation se signale ici, et la fiche le lit : voir pastille-conv.ts. */}
                <OuReglages.Provider value={reglagesEnPage ? "page" : null}>{children}</OuReglages.Provider>
                <NombreFournisseur value={pastilles}>
                  <FicheAgent />
                </NombreFournisseur>
              </div>
              </CompterFournisseur>
            </main>
            <OuReglages.Provider value="case">{reglages}</OuReglages.Provider>
            <nav aria-label={TC.navigation} className="hidden h-[68px] flex-none bg-c-barre px-1 pb-[env(safe-area-inset-bottom)] @max-[700px]:flex">
              <BoutonBas
                nom={TC.conversations}
                icone="conversations"
                actif={surConversation}
                onClick={() => {
                  setListe(true);
                  if (!surConversation) router.push("/clone");
                }}
              />
              {RACCOURCIS.map((r) => (
                <LienBas key={r.href} {...r} actif={chemin === r.href || chemin.startsWith(`${r.href}/`)} nombre={r.icone === "aValider" ? nb : null} />
              ))}
            </nav>
          </div>
          <FenetreNouvelAgent />
          {recherche.montee && (
            <Suspense fallback={null}>
              <Recherche ouverte={recherche.ouverte} fermer={recherche.fermer} appel={recherche.appel} compte={utilisateur} prenom={prenom} cloneSeul={cloneSeul} />
            </Suspense>
          )}
        </div>
      </FournirAgents>
      </FileContexte.Provider>
      </ListeContexte.Provider>
    </FournirHabitsCompte>
    </FournirProfil>
    </CompteOnglet.Provider>
  );
}

/** Ce que le clic droit ou l'appui long sur une ligne de la barre demande : l'ouvrir, ou l'ouvrir à l'appui long. */
type MenuLigne = { onContextMenu: (e: React.MouseEvent<HTMLElement>) => void; onPointerDown: (e: React.PointerEvent<HTMLElement>) => void };

/**
 * L'appui long sur une ligne qui a un menu n'ouvre plus la loupe ni le menu du système (la toile, Rail, .b-tel) : le menu
 * s'ouvre au doigt à toute largeur (une tablette aussi), le texte ne se sélectionne plus au téléphone.
 */
const SANS_MENU_SYSTEME = "[-webkit-touch-callout:none] @max-[700px]:select-none";

/**
 * Le clone et ses agents dans la barre, avec leur menu (la toile, Rail : menuDe, menuPour, appuiPour ; décision de Julien du
 * 13.12.2026, issue 457) : au clic droit, à l'appui long au téléphone. Ouvrir la fiche du clone mène à sa conversation et l'y
 * ouvre (la toile, agirAilleurs) ; celle d'un autre agent s'ouvre là où l'on est, sans changer d'écran (un clic sur lui mène,
 * lui, à sa conversation). Renommer l'ouvre sur son nom. La ligne reprend le focus d'abord, pour qu'il lui revienne à la fermeture.
 * `conversation` : l'écran est la conversation du clone ; `chemin` dit celle de quel agent est ouverte.
 */
function AgentsDuRail({ conversation, chemin, nom, fermerListe }: { conversation: boolean; chemin: string; nom: string; fermerListe: () => void }) {
  const { agents, ouvrirFiche } = useAgents();
  const { ouvrir, appui, menu } = useMenuContexte();
  const router = useRouter();
  // Lue à jour au moment du choix : le menu garde ses lignes depuis son ouverture, et une fiche refermée entre-temps
  // ne doit pas passer pour ouverte (le focus ne reviendrait plus à la ligne).
  const ouvrirFicheAJour = useRef(ouvrirFiche);
  useEffect(() => {
    ouvrirFicheAJour.current = ouvrirFiche;
  });
  const attente = useRef(0);
  useEffect(() => () => cancelAnimationFrame(attente.current), []);
  // Partie de la conversation pendant l'attente de la pastille : la fiche du clone ne s'ouvre plus ailleurs.
  useEffect(() => {
    if (!conversation) cancelAnimationFrame(attente.current);
  }, [conversation]);
  /**
   * Le choix d'une ligne. La fiche du clone part de la pastille de l'en-tête, comme un clic sur elle ; venue d'un autre écran,
   * elle mène à la conversation et attend sa pastille (3 s au plus).
   */
  const agir = useCallback(
    (id: number, renommer: boolean, el: HTMLElement | null) => {
      // Un nouveau choix remplace l'attente d'un précédent.
      cancelAnimationFrame(attente.current);
      el?.focus({ preventScroll: true });
      if (id !== PREMIER) return ouvrirFicheAJour.current(id, undefined, renommer);
      // Au téléphone, la liste cache la conversation et sa pastille : elle se ferme d'abord, la pastille se mesure affichée.
      fermerListe();
      if (!conversation) router.push("/clone");
      const debut = Date.now();
      const essayer = () => {
        const p = document.querySelector("[data-pastille-clone]");
        if (p && p.getClientRects().length) return ouvrirFicheAJour.current(PREMIER, departDePastille(p), renommer);
        if (Date.now() - debut > 3000) {
          if (window.location.pathname === "/clone") ouvrirFicheAJour.current(PREMIER, undefined, renommer);
          return;
        }
        attente.current = requestAnimationFrame(essayer);
      };
      essayer();
    },
    [conversation, router, fermerListe],
  );
  const menuDe = (id: number, titre: string): MenuLigne => {
    const ouvrirIci = (e: Ouverture | React.MouseEvent<Element>) => {
      const el = e.currentTarget instanceof HTMLElement ? e.currentTarget : null;
      const puis = (renommer: boolean) => () => agir(id, renommer, el);
      ouvrir(e, titre, lignesDuRail({ clone: id === PREMIER }, { fiche: puis(false), renommer: puis(true) }, TC.menuRail));
    };
    return { onContextMenu: ouvrirIci, onPointerDown: (e) => appui(e, ouvrirIci) };
  };
  const autres = agents?.filter((a) => a.id !== PREMIER) ?? [];
  return (
    <>
      <LienClone conversation={conversation} nom={nom} fermerListe={fermerListe} menu={menuDe(PREMIER, nom)} />
      <ListeAgents autres={autres} menuDe={menuDe} chemin={chemin} fermerListe={fermerListe} />
      {menu}
    </>
  );
}

/**
 * Le clone dans la barre : il mène à sa conversation. Une seule ligne marquée : quand la fiche d'un autre agent est ouverte,
 * c'est la sienne.
 */
function LienClone({ conversation, nom, fermerListe, menu }: { conversation: boolean; nom: string; fermerListe: () => void; menu: MenuLigne }) {
  const { fiche, agents, etatClone } = useAgents();
  // En pause, par vous ou par MEGGA : la ligne le dit sur tous les écrans ; le bandeau de la conversation dit lequel.
  const enPause = enPauseDansLaBarre(etatClone, agents);
  // La planche marque la carte du clone aussi dans la liste du téléphone (`.app.liste-tel .barre .b-tuile.on`, écrit
  // exprès dans Rail.dc.html, là où elle démarque les lignes d'agents) : seule la fiche d'un autre agent la démarque.
  const marque = conversation && !(fiche && fiche.id !== PREMIER);
  return (
    <Link
      href="/clone"
      aria-current={conversation ? "page" : undefined}
      onClick={fermerListe}
      onContextMenu={menu.onContextMenu}
      onPointerDown={menu.onPointerDown}
      className={`${SANS_MENU_SYSTEME} flex min-h-[52px] flex-none items-center gap-2.5 rounded-[12px] px-2.5 py-2 text-c-texte no-underline group-data-repliee/barre:size-14 group-data-repliee/barre:rounded-[16px] group-data-repliee/barre:justify-center group-data-repliee/barre:p-0 @max-[700px]:group-data-repliee/barre:size-auto @max-[700px]:group-data-repliee/barre:rounded-[12px] @max-[700px]:group-data-repliee/barre:justify-start @max-[700px]:group-data-repliee/barre:px-2.5 @max-[700px]:group-data-repliee/barre:py-2 ${marque ? "bg-c-choisi" : "hover:bg-c-eleve"}`}
    >
      <VisageClone place="barre" className="size-9 group-data-repliee/barre:size-10 @max-[700px]:group-data-repliee/barre:size-9" />
      <span className="flex min-w-0 flex-1 flex-col group-data-repliee/barre:hidden @max-[700px]:group-data-repliee/barre:flex">
        <b className="text-[14px] leading-5 font-medium">{nom}</b>
        <span className="truncate text-[12.5px] leading-5 text-c-texte-2">{enPause ? TC.prevu.enPause : TC.votreClone}</span>
      </span>
    </Link>
  );
}

/**
 * Le thème, à gauche de l'engrenage (la toile, Rail, .b-theme) : le clair passe en Graphite, Graphite revient au clair. Il
 * se pose par-dessus la carte du titulaire, comme la toile, pour que la rangée n'ait qu'une ligne ; le survol de l'un
 * éclaire l'autre. Les Réglages gardent les trois choix, « Système » compris, que ce raccourci ne sait pas dire : quand
 * l'appareil décide, le bouton montre le thème rendu et en pose un explicite.
 *
 * Son `outline:none` n'est pas repris, et ce n'est pas un arbitrage : dans la toile aussi l'anneau gagne, `app.css` le
 * donnant à tout bouton (`.app button:focus-visible`, 0,2,1) contre `.b-theme` (0,1,0). L'anneau bleu et le fond au
 * focus sont donc la planche autant que globals.css ; au clavier les deux rendent la même chose. Au clic de souris elles
 * diffèrent, et c'est le second écart ci-dessous.
 *
 * Deux écarts voulus. Le prénom s'arrête 25 px avant le disque (`pr-[25px]` dans CarteMoi), là où la planche le laisse
 * passer dessous : un clic sur ce qui ressemble au nom basculerait le thème au lieu d'ouvrir les Réglages. Les 25 px sont
 * l'exacte largeur du recouvrement, la même à toute largeur de barre (le disque est à 41 px du bord droit, le prénom
 * s'arrête à 48). Et le `blur()` que le script de la planche fait au clic de souris, en épargnant le clavier
 * (`e.detail !== 0`), n'est pas repris : il perdrait la place du focus pour qui clique puis tabule, et `html.souris`
 * (globals.css) retire déjà l'anneau après un clic.
 */
function BoutonTheme() {
  const sombre = useSombreEffectif();
  return (
    <button
      type="button"
      onClick={() => changerTheme(sombre ? "clair" : "sombre")}
      aria-label={sombre ? TC.themeVersClair : TC.themeVersSombre}
      className="theme-clone absolute top-1/2 right-[41px] -mt-[18px] grid size-8 place-items-center rounded-full text-c-texte-3 transition-colors duration-150 ease-[ease] [-webkit-tap-highlight-color:transparent] hover:bg-c-trait hover:text-c-texte focus-visible:bg-c-trait focus-visible:text-c-texte motion-reduce:transition-none group-data-repliee/barre:hidden @max-[700px]:group-data-repliee/barre:grid"
    >
      <IconeClone nom="theme" className={`size-[18px] ${sombre ? "-scale-x-100" : ""}`} />
    </button>
  );
}

/** Un outil en tête de la barre (la toile, Rail, .b-outil) : la loupe et le « + ». */
const OUTIL = "grid size-10 flex-none place-items-center rounded-[12px] bg-c-eleve text-c-texte hover:bg-c-btn2-survol";

/** Le « + » de la barre (la toile, Rail, .b-outil) : il ouvre la fenêtre « Nouvel agent ». */
function BoutonNouvelAgent() {
  const { ouvrirCreation } = useAgents();
  return (
    <button
      type="button"
      onClick={() => ouvrirCreation()}
      aria-label={TC.agents.nouvelAgent}
      title={TC.agents.nouvelAgent}
      className={OUTIL}
    >
      <IconeClone nom="plus" />
    </button>
  );
}

/**
 * Les autres agents du titulaire sous le clone (la toile, Rail, .b-ligne) : leur visage, leur prénom et leur métier. Un clic
 * mène à leur conversation (docs/clones-et-agents.md, lot 2) ; leur fiche s'ouvre de la pastille de cette conversation, ou
 * de leur menu. La barre ne grandit pas : elle défile.
 */
function ListeAgents({ autres, menuDe, chemin, fermerListe }: { autres: AgentVu[]; menuDe: (id: number, titre: string) => MenuLigne; chemin: string; fermerListe: () => void }) {
  const { fiche, versions } = useAgents();
  if (!autres.length) return null;
  return (
    <>
      <div className="h-3 flex-none" />
      <ul className="m-0 flex list-none flex-col gap-0.5 p-0 group-data-repliee/barre:items-center @max-[700px]:group-data-repliee/barre:items-stretch">
        {autres.map((a) => {
          const adresse = `/clone/agents/${a.id}`;
          const ici = chemin === adresse;
          // Une seule ligne marquée : la conversation ouverte, ou la fiche d'un autre agent ouverte par-dessus.
          const on = fiche && fiche.id !== PREMIER ? fiche.id === a.id : ici;
          return (
            <li key={a.id} className="flex-none">
              <Link
                href={adresse}
                onClick={fermerListe}
                {...menuDe(a.id, a.prenom)}
                aria-label={a.prenom}
                aria-current={ici ? "page" : undefined}
                className={`${SANS_MENU_SYSTEME} flex w-full items-center gap-3 rounded-[14px] border-0 px-2.5 py-2 text-left text-c-texte no-underline group-data-repliee/barre:w-14 group-data-repliee/barre:justify-center group-data-repliee/barre:p-2 @max-[700px]:group-data-repliee/barre:w-full @max-[700px]:group-data-repliee/barre:justify-start @max-[700px]:group-data-repliee/barre:px-2.5 ${on ? "bg-c-choisi @max-[700px]:bg-transparent" : "bg-transparent hover:bg-c-eleve"}`}
              >
                <VisageAgent agent={a} place="barre" className="size-10" version={versions[a.id]} />
                <span className="flex min-w-0 flex-1 flex-col group-data-repliee/barre:hidden @max-[700px]:group-data-repliee/barre:flex">
                  <b className="truncate text-[14.5px] leading-5 font-[600]">{a.prenom}</b>
                  <span className="truncate text-[12.5px] leading-[18px] text-c-texte-2">{specialiteDe(a)}</span>
                </span>
              </Link>
            </li>
          );
        })}
      </ul>
    </>
  );
}

/** La fenêtre « Nouvel agent », au-dessus des écrans, tant qu'elle est ouverte. */
function FenetreNouvelAgent() {
  const { creation } = useAgents();
  if (!creation) return null;
  return (
    <Suspense fallback={null}>
      <NouvelAgent />
    </Suspense>
  );
}

const BAS = "flex min-w-0 flex-1 flex-col items-center justify-center gap-1 text-[11px] leading-[14px] font-medium no-underline";

function LienBas({ href, nom, icone, actif, nombre }: Raccourci & { actif: boolean; nombre: string | null }) {
  return (
    <Link href={href} aria-current={actif ? "page" : undefined} className={`${BAS} ${actif ? "text-c-texte" : "text-c-texte-3"}`}>
      <span className="relative">
        <IconeClone nom={icone} className="size-6" />
        {nombre && <span className="absolute top-[-4px] left-full ml-0.5 text-[11px] font-[600] text-c-texte">{nombre}</span>}
      </span>
      {nom}
    </Link>
  );
}

function BoutonBas({ nom, icone, actif, onClick }: { nom: string; icone: NomIconeClone; actif: boolean; onClick: () => void }) {
  return (
    <button type="button" onClick={onClick} aria-current={actif ? "page" : undefined} className={`${BAS} ${actif ? "text-c-texte" : "text-c-texte-3"}`}>
      <IconeClone nom={icone} className="size-6" />
      {nom}
    </button>
  );
}

/** Le titulaire en bas de la barre (la toile, .b-moi) : son initiale, son prénom et l'engrenage des réglages. */
function CarteMoi({ prenom }: { prenom: string }) {
  return (
    <>
      <span className="grid size-[34px] flex-none place-items-center rounded-[11px] bg-c-texte text-[14px] font-[600] text-c-fond">{(prenom.trim()[0] ?? "").toUpperCase()}</span>
      <span className="min-w-0 flex-1 truncate pr-[25px] text-left group-data-repliee/barre:hidden @max-[700px]:group-data-repliee/barre:inline">{prenom}</span>
      <IconeClone nom="reglages" className="ml-auto size-[18px] text-c-texte-3 group-data-repliee/barre:hidden @max-[700px]:group-data-repliee/barre:block" />
    </>
  );
}

/** Les classes du titulaire en bas de la barre (la toile, .b-moi). */
const MOI =
  "flex w-full items-center gap-2.5 rounded-[14px] border-0 px-2.5 py-2 text-[14.5px] font-[600] text-c-texte no-underline group-data-repliee/barre:w-14 group-data-repliee/barre:justify-center group-data-repliee/barre:p-2 @max-[700px]:group-data-repliee/barre:w-auto @max-[700px]:group-data-repliee/barre:justify-start @max-[700px]:group-data-repliee/barre:px-2.5";
