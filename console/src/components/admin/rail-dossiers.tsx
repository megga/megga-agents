"use client";

import dynamic from "next/dynamic";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { Fragment, useEffect, useLayoutEffect, useRef, useState } from "react";
import { Icone, type NomIcone } from "@/components/admin/icones";
import { LogoMegga } from "@/components/admin/logo-megga";
import { actifSi, EnRoute, FournirBarre, useActif } from "@/components/admin/lien-en-route";
import { basculerTheme, pivoterIcone, sombreDe, useThemeVise } from "@/components/admin/vague-theme";
import { useTheme } from "@/app/admin/(espace)/reglages/theme";
import { COOKIE_RAIL, sectionDe, type EntreeSection, type Section } from "@/lib/admin/sections";
import { TA } from "@/lib/admin/textes";

// La barre de la console (toile Console MEGGA, K-Rail, 06.12.2026) : le logo et le bouton qui la replie, « Chercher ⌘K » en
// tête, deux groupes (Clients : Entreprises, Clones ; MEGGA : Vue d'ensemble, Santé, Argent, Journal, Équipe), bornés aux
// droits (sectionsRail) ; en bas, le compte (initiale, prénom, l'engrenage) mène aux Réglages, la bascule du thème à sa gauche.
// 256 de large, repliée à 84 (les icônes seules, les noms en infobulle) : l'état est gardé dans un cookie que la coquille lit
// (layout.tsx), la barre s'affiche donc d'emblée comme on l'a laissée. Sous 700 de large (le cadre), une barre de 64 en haut,
// le logo et le menu qui déroule les entrées. L'entrée cliquée prend l'allure de l'active tout de suite (EnRoute, data-actif) ;
// aria-current reste à la page affichée. Les liens préchargent ce que la page a de fixe (son code), jamais ses données : le
// serveur les rend et revérifie le membre à chaque clic (gardePage), un droit retiré vaut donc tout de suite.

const ICONES: Record<Section, NomIcone> = {
  entreprises: "clients",
  clones: "utilisateur",
  vue: "vue",
  sante: "activite",
  argent: "argent",
  journal: "journal",
  equipe: "equipe",
  reglages: "reglages",
};

const GROUPES = { clients: TA.groupeClients, megga: TA.groupeMegga } as const;

// La recherche ne se charge qu'à sa première ouverture : rien de plus au premier affichage de la coquille.
const Recherche = dynamic(() => import("@/components/admin/recherche").then((m) => m.Recherche), { ssr: false });

/** La coquille est ouverte : les fenêtres et les menus en portail prennent aussi les couleurs et la police de l'admin. */
export function ActiverDossiers({ classes }: { classes: string }) {
  useEffect(() => {
    const racine = document.documentElement;
    const ajoutees = ["dossiers-actif", ...classes.split(/\s+/).filter(Boolean)];
    racine.classList.add(...ajoutees);
    return () => racine.classList.remove(...ajoutees);
  }, [classes]);
  return null;
}

/**
 * Une marque qu'une page pose pour la coquille, lue en CSS par `:has()`. Rendue par le serveur, elle vaut dès le premier
 * affichage. La console garde les pages quittées, cachées (cacheComponents, React Activity) : une page cachée arrête ses
 * effets, et la marque s'y retire, pour qu'une page quittée ne décide pas de l'allure de la suivante ; revenue à l'écran, elle
 * se repose. useLayoutEffect : avant que l'écran ne se peigne, sans une image de travers.
 */
function Marque({ nom }: { nom: "data-dossier-ouvert" | "data-page-pleine" }) {
  const marque = useRef<HTMLSpanElement>(null);
  useLayoutEffect(() => {
    const m = marque.current;
    m?.setAttribute(nom, "");
    return () => m?.removeAttribute(nom);
  }, [nom]);
  return <span ref={marque} hidden {...{ [nom]: "" }} />;
}

/** Un dossier ouvert (au téléphone, la liste s'efface devant lui). */
export const MarqueDossierOuvert = () => <Marque nom="data-dossier-ouvert" />;

/** Une page qui prend toute la place (liste et dossier, tableau) : la coquille retire sa colonne centrée (layout). */
export const MarquePagePleine = () => <Marque nom="data-page-pleine" />;

/** Le demi-cercle de la bascule du thème (toile, Font Awesome 6 Solid, circle-half-stroke), retourné en sombre. */
function DemiCercle({ sombre }: { sombre: boolean }) {
  return (
    <svg width="18" height="18" viewBox="-64 -64 640 640" aria-hidden fill="currentColor" style={sombre ? { transform: "scaleX(-1)" } : undefined}>
      <path d="M448 256c0-106-86-192-192-192v384c106 0 192-86 192-192M0 256a256 256 0 1 1 512 0a256 256 0 1 1-512 0" />
    </svg>
  );
}

function BasculeTheme() {
  const theme = useTheme();
  const vise = useThemeVise();
  const bouton = useRef<HTMLButtonElement>(null);
  // Le thème qu'on voit (ou que vise la vague en cours) ; avant le navigateur, le clair, comme la page.
  const sombre = theme === undefined ? false : sombreDe(vise ?? theme);
  const avant = useRef<boolean | null>(null);
  useEffect(() => {
    if (theme === undefined) return;
    // L'icône pivote quand elle change : au choix, au retour d'une vague, ou quand Apparence choisit ailleurs ; pas à
    // l'arrivée de la page.
    if (avant.current !== null && avant.current !== sombre) requestAnimationFrame(() => requestAnimationFrame(() => pivoterIcone(bouton.current)));
    avant.current = sombre;
  }, [sombre, theme]);
  return (
    <button
      ref={bouton}
      type="button"
      className="ko-theme"
      aria-label={sombre ? TA.versThemeClair : TA.versThemeSombre}
      onClick={(e) => {
        // Un clic de souris ne laisse pas de contour ; le clavier (detail 0) le garde.
        if (e.detail !== 0) e.currentTarget.blur();
        basculerTheme(sombre ? "clair" : "sombre", e.currentTarget);
      }}
    >
      <DemiCercle sombre={sombre} />
    </button>
  );
}

export function RailDossiers({ entrees, prenom, initiale, replie: replieInitial, alertes, clones }: {
  entrees: EntreeSection[];
  /** Le prénom du membre, en bas de la barre, et son initiale dans le carré. */
  prenom: string;
  initiale: string;
  /** La barre repliée, telle que le cookie la garde (lue par la coquille). */
  replie: boolean;
  /** Les Alertes et les Destinations des Réglages, que seul un périmètre complet voit (pour la recherche). */
  alertes: boolean;
  clones: boolean;
}) {
  const chemin = usePathname();
  const ici = sectionDe(entrees, chemin)?.section ?? null;
  const [active, signaler] = useActif<Section>(ici);
  const [replie, setReplie] = useState(replieInitial);
  const [menu, setMenu] = useState(false);
  const [cherche, setCherche] = useState(false);
  const [chargee, setChargee] = useState(false);
  const reglages = entrees.find((e) => e.section === "reglages");
  const groupes = (["clients", "megga"] as const).map((g) => ({ g, liste: entrees.filter((e) => e.groupe === g) })).filter((x) => x.liste.length);

  // Le menu du téléphone se referme à chaque page.
  const [cheminVu, setCheminVu] = useState(chemin);
  if (cheminVu !== chemin) {
    setCheminVu(chemin);
    setMenu(false);
  }

  function ouvrirRecherche() {
    setChargee(true);
    setCherche(true);
    setMenu(false);
  }

  // Au téléphone, les entrées dorment dans le menu fermé (display: none) : leurs liens ne préchargent pas en entrant à l'écran.
  // On demande donc le même préchargement une fois la page calme, pour toutes les tailles : le code et ce qui est fixe, jamais
  // les données (staleTimes à 0, chaque clic repasse par gardePage).
  const router = useRouter();
  const hrefs = entrees.map((e) => e.href).join(" ");
  useEffect(() => {
    const charger = () => hrefs.split(" ").forEach((h) => router.prefetch(h));
    if (typeof requestIdleCallback !== "function") {
      const t = setTimeout(charger, 1000);
      return () => clearTimeout(t);
    }
    const id = requestIdleCallback(charger, { timeout: 2000 });
    return () => cancelIdleCallback(id);
  }, [hrefs, router]);

  // ⌘K ou Ctrl K, partout dans la console.
  useEffect(() => {
    function touche(e: KeyboardEvent) {
      if ((e.metaKey || e.ctrlKey) && !e.altKey && (e.key === "k" || e.key === "K")) {
        e.preventDefault();
        setChargee(true);
        setCherche(true);
      }
    }
    document.addEventListener("keydown", touche);
    return () => document.removeEventListener("keydown", touche);
  }, []);

  function replier() {
    const r = !replie;
    document.cookie = `${COOKIE_RAIL}=${r ? "replie" : "deplie"}; path=/admin; max-age=31536000; samesite=lax`;
    setReplie(r);
  }

  const entree = (e: EntreeSection) => (
    <Link
      key={e.section}
      href={e.href}
      title={replie ? undefined : e.texte}
      aria-current={ici === e.section ? "page" : undefined}
      data-actif={actifSi(active === e.section)}
      className="ko-r"
    >
      <EnRoute cle={e.section} />
      <Icone nom={ICONES[e.section]} className="ko-ic" />
      <span className="ko-lib">{e.texte}</span>
    </Link>
  );

  return (
    <FournirBarre value={signaler}>
      <nav aria-label={TA.railConsole} className="ko-rail" data-replie={replie ? "" : undefined} data-ouvert={menu ? "" : undefined}>
        <div className="ko-tete-rail">
          <div className="ko-marque">
            <LogoMegga />
          </div>
          <button type="button" className="ko-replier" aria-label={replie ? TA.deplierBarre : TA.replierBarre} aria-expanded={!replie} onClick={replier}>
            <Icone nom="panneau" className="ko-ic" />
          </button>
        </div>
        <button type="button" className="ko-burger" aria-label={TA.menu} aria-expanded={menu} onClick={() => setMenu((m) => !m)}>
          <Icone nom="menu" className="ko-ic" />
        </button>
        <div className="ko-entrees">
          <button type="button" className="ko-r ko-r-chercher" aria-haspopup="dialog" onClick={ouvrirRecherche}>
            <Icone nom="chercher" className="ko-ic" />
            <span className="ko-lib">{TA.chercher}</span>
            <kbd className="ko-kbd">{TA.raccourciChercher}</kbd>
          </button>
          {groupes.map(({ g, liste }) => (
            <Fragment key={g}>
              <span className="ko-section">{GROUPES[g]}</span>
              {liste.map(entree)}
            </Fragment>
          ))}
          {reglages && (
            <div className="ko-bas">
              <Link
                href={reglages.href}
                aria-current={ici === "reglages" ? "page" : undefined}
                aria-label={replie ? TA.reglages : undefined}
                data-actif={actifSi(active === "reglages")}
                className="ko-moi"
              >
                <EnRoute cle="reglages" />
                <span className="ko-moi-ini" aria-hidden>{initiale}</span>
                <span className="ko-moi-nom">{prenom}</span>
                <Icone nom="reglages" className="ko-ic" />
              </Link>
              <BasculeTheme />
            </div>
          )}
        </div>
      </nav>
      {chargee && <Recherche ouvert={cherche} onFermer={() => setCherche(false)} alertes={alertes} clones={clones} />}
    </FournirBarre>
  );
}
