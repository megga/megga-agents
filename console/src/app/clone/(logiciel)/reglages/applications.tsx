"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { BOUTON } from "@/components/clone/fenetre";
import { IconeClone } from "@/components/clone/icones";
import { type EtatAccueil, fournisseurDe, SERVICES } from "@/lib/clone-accueil";
import type { ApplicationVue, PageApplications } from "@/lib/clone-applications";
import { type AvisCle, applicationDe } from "@/lib/clone-cle";
import { type CarteConnexion, COMPTES_DIRECTS, logoAdmis, type OutilVu, type ServeurOutils } from "@/lib/clone-outils";
import { LIENS_LEGAUX } from "@/lib/liens-legaux";
import { TC } from "@/lib/textes-clone";
import { FenetreConnexion, Tuile } from "../connexion";
import { avisRetour, FenetreCle } from "../fenetre-cle";
import { BrancherCompte, Confirmer, lireJson, poster } from "../gestes";

// Applications (la toile, Applications.dc.html, montée dans les Réglages) : le catalogue cherché, les applications
// connectées, la page d'une application, la fenêtre « Se connecter à … » et la confirmation pour déconnecter. Les données
// viennent des routes du clone qui existent : les comptes directs (/accueil : Gmail, Agenda Google, Outlook, Agenda Outlook),
// les serveurs du catalogue de MEGGA et les applications à clé (/outils), le catalogue des applications (/applications, par
// /api/clone/applications). Les catégories, les autorisations action par action et les déclencheurs de la toile attendent
// leurs routes : ils ne sont pas montrés.

const LOGOS_COMPTES: Record<string, string> = { gmail: "gmail", google_agenda: "googlecalendar", outlook: "outlook", outlook_agenda: "outlook", calcom: "cal" };
const nb = (n: number) => n.toLocaleString("fr-FR").replace(/[  ]/g, " ");
/** Le nombre d'applications que MEGGA annonce (textes externes, « 1 800+ applications ») : la toile l'arrondit à la centaine. */
const ANNONCE = 1800;

type Entree = {
  id: string;
  nom: string;
  description: string;
  logo?: string;
  genre: "compte" | "outil" | "cle" | "catalogue";
  etat: string;
  compte?: string;
  serveur?: ServeurOutils;
};

const branchee = (e: Entree) => e.etat !== "non_branche";
const carteDe = (e: Entree): CarteConnexion => ({ service: e.id, nom: e.nom, ...(e.logo ? { logo: e.logo } : {}), ...(e.genre === "outil" || e.genre === "catalogue" ? { chezApplication: true as const } : {}) });

/** Le logo copié sur notre domaine d'un serveur du catalogue, d'une application à clé ou d'un compte direct. */
function logoDe(id: string): string | undefined {
  const nom = LOGOS_COMPTES[id] ?? applicationDe(id) ?? (id.startsWith("c-") ? id.slice(2) : id);
  return logoAdmis(`/logos/${nom}.svg`) ?? undefined;
}

/** Ce qu'une ligne dit sous le nom : le compte, ou l'état, ou la description. */
function sousTexte(e: Entree): string {
  if (e.etat === "actif") return e.compte ?? TC.connectee;
  if (e.etat === "a_rebrancher") return TC.accesExpire;
  if (e.etat === "pause") return TC.outilAChange;
  if (e.etat === "hors_catalogue") return TC.horsCatalogue;
  return e.description;
}

function Verifie({ grand = false }: { grand?: boolean }) {
  return (
    <svg viewBox="0 0 24 24" fill="currentColor" role="img" aria-label={TC.applis.verifiee} className={`flex-none text-c-verifie ${grand ? "ml-2 inline-block size-[22px] align-[-3px]" : "block size-4"}`}>
      <g>
        <rect x="3.6" y="3.6" width="16.8" height="16.8" rx="4.6" />
        <rect x="3.6" y="3.6" width="16.8" height="16.8" rx="4.6" transform="rotate(45 12 12)" />
      </g>
      <path d="M8.4 12.3l2.5 2.5 4.8-5.2" fill="none" stroke="#FFFFFF" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

/** Une ligne d'application (la toile, .ap-l) : toute la ligne ouvre sa page ; l'action apparaît au survol, « Connectée » reste. */
function Ligne({ e, ouvrir, agir, deconnecter = false }: { e: Entree; ouvrir: () => void; agir: () => void; deconnecter?: boolean }) {
  const lie = (e.etat === "actif" || e.etat === "pause") && !deconnecter;
  return (
    <div className="group relative flex min-w-0 items-center gap-4 rounded-2xl p-3 hover:bg-c-carte @max-[700px]:px-2 @max-[700px]:py-2.5" data-testid={`appli-${e.id}`}>
      <button type="button" aria-label={e.nom} onClick={ouvrir} className="absolute inset-0 cursor-pointer rounded-[inherit] border-0 bg-transparent p-0" />
      <span className="pointer-events-none relative">
        <Tuile carte={carteDe(e)} moyenne />
      </span>
      <span className="pointer-events-none relative flex min-w-0 flex-1 flex-col">
        <span className="flex min-w-0 items-center gap-[5px]">
          <b className="min-w-0 truncate text-[15px] leading-[22px] font-normal text-c-texte">{e.nom}</b>
          <Verifie />
        </span>
        <span className="truncate text-[13.5px] leading-5 text-c-texte-2">{sousTexte(e)}</span>
      </span>
      {lie ? (
        <button type="button" onClick={agir} className="relative inline-flex h-9 flex-none cursor-pointer items-center gap-1.5 rounded-[40px] border-0 bg-transparent px-1 text-[14px] font-medium text-c-vert hover:text-c-vert-vif">
          <IconeClone nom="coche" className="size-3.5" />
          {TC.connectee}
        </button>
      ) : (
        e.etat !== "hors_catalogue" || deconnecter ? (
          <button
            type="button"
            onClick={agir}
            className={`absolute top-1/2 right-3 inline-flex h-9 -translate-y-1/2 cursor-pointer items-center rounded-[40px] border-0 bg-c-champ px-3 text-[14px] font-medium whitespace-nowrap opacity-0 transition-[opacity,background-color] duration-150 group-hover:opacity-100 group-focus-within:opacity-100 hover:bg-c-trait pointer-coarse:opacity-100 @max-[700px]:hidden text-c-texte`}
          >
            {deconnecter ? TC.deconnecter : e.etat === "a_rebrancher" ? TC.reconnecter : TC.connecter}
          </button>
        ) : null
      )}
    </div>
  );
}

function Section({ titre, children, voir }: { titre: string; children: React.ReactNode; voir?: { texte: string; faire: () => void } }) {
  return (
    <section className="mt-9 first:mt-5">
      <div className="mb-1.5 ml-3">
        <h3 className="m-0 text-[13px] leading-[18px] font-medium text-c-texte-3">{titre}</h3>
      </div>
      {children}
      {voir && (
        <button type="button" onClick={voir.faire} className="mt-2 ml-3 inline-flex cursor-pointer items-center gap-1.5 border-0 bg-transparent px-0 py-1.5 text-[14px] leading-5 text-c-texte-2 hover:text-c-texte">
          {voir.texte}
          <IconeClone nom="chevronDroite" className="size-3" />
        </button>
      )}
    </section>
  );
}

function Retour({ texte, faire }: { texte: string; faire: () => void }) {
  return (
    <button type="button" onClick={faire} className="mb-3 inline-flex cursor-pointer items-center gap-1.5 self-start @max-[700px]:hidden border-0 bg-transparent px-0 py-1.5 text-[14.5px] text-c-texte-2 hover:text-c-texte">
      <IconeClone nom="chevronGauche" className="size-4" />
      {texte}
    </button>
  );
}

function Outils({ titre, outils }: { titre: string; outils: OutilVu[] }) {
  if (!outils.length) return null;
  return (
    <div className="flex flex-col gap-1.5">
      <span className="text-[13px] font-semibold text-c-texte-2">{titre}</span>
      {outils.map((o, i) => (
        <div key={`${i}-${o.nom}`} className="flex min-w-0 flex-col text-[14.5px]">
          {/* Ce que l'outil peut faire : un outil qui passe de lire à agir se voit, même sans autre changement. */}
          <span className="flex min-w-0 flex-wrap items-baseline gap-x-2">
            <b className="break-words">{o.nom}</b>
            {TC.genresOutil[o.genre] && <span className="text-[13px] font-semibold text-c-texte-2">{TC.genresOutil[o.genre]}</span>}
          </span>
          {o.description && <span className="break-words text-[14px] text-c-texte-2">{o.description}</span>}
        </div>
      ))}
    </div>
  );
}

/** Une liste d'outils qui a changé et attend l'accord (sous-lot 26.2) : ajouts, changements, retraits, puis « Accepter ». Écran fixe : la liste a sa hauteur et défile dedans. */
export function ChangementsOutils({ s, accepter }: { s: ServeurOutils; accepter: () => void }) {
  const c = s.changements;
  if (!c) return null;
  return (
    <div className="mt-5 flex flex-col gap-3 rounded-[18px] bg-c-carte p-4">
      <div className="flex max-h-[360px] flex-col gap-3 overflow-y-auto [scrollbar-width:thin]" data-testid={`changements-${s.id}`}>
        <Outils titre={TC.outilsAjoutes} outils={c.ajoutes} />
        <Outils titre={TC.outilsModifies} outils={c.modifies} />
        {c.retires.length > 0 && (
          <div className="flex flex-col gap-1.5">
            <span className="text-[13px] font-semibold text-c-texte-2">{TC.outilsRetires}</span>
            <span className="text-[14.5px] break-words">{c.retires.join(", ")}</span>
          </div>
        )}
      </div>
      <div className="flex justify-end">
        <button type="button" className={BOUTON} onClick={accepter}>
          {TC.accepter}
        </button>
      </div>
    </div>
  );
}

const GRILLE = "grid grid-cols-2 gap-x-8 gap-y-1.5 @max-[700px]:grid-cols-1";

export function EcranApplications({
  comptes,
  serveurs,
  catalogue,
  retour,
  retourOutils,
  service,
}: {
  comptes: EtatAccueil | null;
  serveurs: ServeurOutils[];
  catalogue: PageApplications | null;
  retour: "refuse" | "erreur" | null;
  retourOutils: "branche" | "refuse" | "erreur" | null;
  service: string | null;
}) {
  const [etat, setEtat] = useState(comptes);
  const [liste, setListe] = useState(serveurs);
  const [page, setPage] = useState<PageApplications>(catalogue ?? { applications: [] });
  const [q, setQ] = useState("");
  const [trouvees, setTrouvees] = useState<PageApplications | null>(null);
  // La recherche en panne : dite, jamais prise pour « Aucune application ».
  const [rechercheEnPanne, setRechercheEnPanne] = useState(false);
  // Un échec de la page suivante : un nouvel essai, deux secondes plus tard.
  const [essai, setEssai] = useState(0);
  const [tout, setTout] = useState(false);
  const [vue, setVue] = useState<{ ou: "catalogue" | "connectees" | "appli"; id?: string; parent?: "catalogue" | "connectees" }>({ ou: "catalogue" });
  const [connexion, setConnexion] = useState<Entree | null>(null);
  const [attente, setAttente] = useState(false);
  const [demande, setDemande] = useState<Entree | null>(null);
  const [accepter, setAccepter] = useState<Entree | null>(null);
  const [cle, setCle] = useState<{ e: Entree; avis: AvisCle | null } | null>(null);
  const [cleOuverte, setCleOuverte] = useState(false);
  const [note, setNote] = useState<string | null>(() => {
    const dejaBranche = !!comptes?.comptes.some((c) => c.etat === "branche");
    if (retour === "refuse") return dejaBranche ? TC.autorisationRefusee : TC.compteRefuse;
    if (retour === "erreur") return TC.erreurGenerale;
    if (serveurs.some((x) => x.id === service && x.champs)) return null;
    return retourOutils === "refuse" ? TC.outilRefuse : retourOutils === "erreur" ? TC.erreurGenerale : null;
  });

  // Le retour d'un fournisseur ou d'un éditeur lu une fois : l'adresse redevient celle de l'écran.
  useEffect(() => {
    const p = new URLSearchParams(window.location.search);
    if (p.has("compte") || p.has("outils")) window.history.replaceState(null, "", "/clone/reglages/applications");
  }, []);
  // Une application à clé de retour d'une page d'accord : sa fenêtre se rouvre avec son avis.
  useEffect(() => {
    const s = serveurs.find((x) => x.id === service && x.champs && x.etat !== "actif" && x.etat !== "pause");
    const a = s ? avisRetour(s.id, retourOutils === "branche" ? null : retourOutils) : null;
    if (!a || !s) return;
    // eslint-disable-next-line react-hooks/set-state-in-effect -- lu une fois monté : au rendu du serveur, aucun stockage
    setCle({ e: { id: s.id, nom: s.nom, description: "", logo: logoDe(s.id), genre: "cle", etat: s.etat, serveur: s }, avis: a.avis });
    setCleOuverte(true);
  }, [serveurs, retourOutils, service]);

  const relire = useCallback(async () => {
    const [e, l] = await Promise.all([lireJson<EtatAccueil>("/api/clone/accueil"), lireJson<ServeurOutils[]>("/api/clone/outils/liste")]);
    if (e) setEtat(e);
    if (l) setListe(l);
  }, []);

  // La recherche : au catalogue du clone, un quart de seconde après la dernière lettre ; une réponse dépassée est laissée.
  const demandee = useRef(0);
  useEffect(() => {
    const t = q.trim();
    const n = ++demandee.current;
    if (!t) return;
    const h = setTimeout(() => {
      void lireJson<PageApplications>(`/api/clone/applications?recherche=${encodeURIComponent(t.slice(0, 100))}`).then((r) => {
        if (n !== demandee.current) return;
        setRechercheEnPanne(!r);
        setTrouvees(r);
      });
    }, 250);
    return () => clearTimeout(h);
  }, [q]);

  // Toutes les entrées : les comptes directs, les serveurs de MEGGA et les applications à clé, puis le catalogue.
  const entrees = useMemo(() => {
    const l: Entree[] = [];
    const branches = (etat?.comptes ?? []).filter((c) => (c.etat === "branche" || c.etat === "a_rebrancher") && (SERVICES as readonly string[]).includes(c.service));
    const fournisseur = branches.length ? fournisseurDe(branches[0].service) : null;
    for (const s of SERVICES) {
      const c = branches.find((x) => x.service === s);
      if (!c && fournisseur && fournisseurDe(s) !== fournisseur) continue;
      if (!etat) continue;
      l.push({ id: s, nom: TC.services[s] ?? s, description: "", logo: logoDe(s), genre: "compte", etat: c ? (c.etat === "branche" ? "actif" : "a_rebrancher") : "non_branche", ...(c?.compte ? { compte: c.compte } : {}) });
    }
    for (const s of liste) l.push({ id: s.id, nom: s.nom, description: "", logo: logoDe(s.id), genre: s.champs ? "cle" : s.id.startsWith("c-") ? "catalogue" : "outil", etat: s.etat, serveur: s });
    return l;
  }, [etat, liste]);
  const vus = useMemo(() => new Set(entrees.map((e) => e.id)), [entrees]);
  const direct = (a: ApplicationVue) => COMPTES_DIRECTS.includes(a.id.slice(2));
  const duCatalogue = (a: ApplicationVue): Entree => ({ id: a.id, nom: a.nom, description: a.description, ...(a.logo ? { logo: a.logo } : {}), genre: "catalogue", etat: a.etat });
  const parId = (id: string): Entree | undefined =>
    entrees.find((e) => e.id === id) ?? [...page.applications, ...(trouvees?.applications ?? [])].map(duCatalogue).find((e) => e.id === id);

  const connectees = entrees.filter(branchee).sort((a, b) => a.nom.localeCompare(b.nom, "fr"));
  const recommandees = [...entrees.filter((e) => !branchee(e)), ...page.applications.filter((a) => !vus.has(a.id) && !direct(a) && a.etat === "non_branche").map(duCatalogue)];
  const t = q.trim().toLowerCase();
  const resultats = t
    ? [...entrees.filter((e) => e.nom.toLowerCase().includes(t)), ...(trouvees?.applications ?? []).filter((a) => !vus.has(a.id) && !direct(a)).map(duCatalogue)]
    : [];

  // La suite du catalogue, quand la liste entière est dépliée et qu'on arrive à son bas.
  const bas = useRef<HTMLDivElement>(null);
  const charge = useRef(false);
  useEffect(() => {
    const el = bas.current;
    if (!el || !tout || !page.suivant || t) return;
    const o = new IntersectionObserver(([x]) => {
      if (!x?.isIntersecting || charge.current || !page.suivant) return;
      charge.current = true;
      void lireJson<PageApplications>(`/api/clone/applications?curseur=${encodeURIComponent(page.suivant)}`).then((r) => {
        charge.current = false;
        if (!r) {
          setTimeout(() => setEssai((k) => k + 1), 2000);
          return;
        }
        setPage((p) => ({ applications: [...p.applications, ...r.applications.filter((a) => !p.applications.some((b) => b.id === a.id))], ...(r.suivant ? { suivant: r.suivant } : {}) }));
      });
    });
    o.observe(el);
    return () => o.disconnect();
  }, [tout, page.suivant, t, essai]);

  const ouvrir = (e: Entree, parent: "catalogue" | "connectees" = "catalogue") => setVue({ ou: "appli", id: e.id, parent });
  const connecter = (e: Entree) => {
    setNote(null);
    if (e.genre === "cle") {
      setCle({ e, avis: null });
      setCleOuverte(true);
    } else setConnexion(e);
  };
  const agir = (e: Entree) => (e.etat === "actif" || e.etat === "pause" ? ouvrir(e) : e.etat === "hors_catalogue" ? setDemande(e) : connecter(e));

  async function continuer() {
    const e = connexion;
    if (!e) return;
    setAttente(true);
    const r =
      e.genre === "compte"
        ? await poster("/api/clone/comptes/lien", { service: e.id, ...(e.id === "gmail" || e.id === "outlook" ? { accord: true } : {}) })
        : await poster("/api/clone/outils/geste", { geste: "brancher", id: e.id });
    if (r.ok && typeof r.corps.url === "string") return window.location.assign(r.corps.url);
    setAttente(false);
    setConnexion(null);
    // Un serveur de MEGGA sans page d'accord : branché tout de suite, ses outils comptés.
    if (r.ok && typeof r.corps.outils === "number") setNote(TC.nOutils(r.corps.outils));
    if (!r.ok && r.corps.erreur !== "") setNote(typeof r.corps.erreur === "string" ? r.corps.erreur : TC.erreurGenerale);
    await relire();
  }

  async function deconnecter(e: Entree) {
    if (e.genre === "compte") {
      const r = await poster("/api/clone/comptes/debrancher", { fournisseur: fournisseurDe(e.id) });
      // Comme l'ancien écran des comptes : jamais « déconnecté » sur un écran qui dit le contraire.
      const relu = await lireJson<EtatAccueil>("/api/clone/accueil");
      if (relu) setEtat(relu);
      const encore = !!relu?.comptes.some((c) => (c.etat === "branche" || c.etat === "a_rebrancher") && (SERVICES as readonly string[]).includes(c.service));
      if (!relu || encore) setNote(TC.erreurGenerale);
      else setNote(r.ok ? (r.corps.revoque === true ? TC.debranche : TC.debrancheNonConfirme) : null);
      const l = await lireJson<ServeurOutils[]>("/api/clone/outils/liste");
      if (l) setListe(l);
      apres(relu, l);
      return;
    }
    const r = await poster("/api/clone/outils/geste", { geste: "retirer", id: e.id });
    if (!r.ok && r.corps.erreur !== "") setNote(typeof r.corps.erreur === "string" ? r.corps.erreur : TC.erreurGenerale);
    const [relu, l] = await Promise.all([lireJson<EtatAccueil>("/api/clone/accueil"), lireJson<ServeurOutils[]>("/api/clone/outils/liste")]);
    if (relu) setEtat(relu);
    if (l) setListe(l);
    apres(relu, l);
  }
  // Après une déconnexion, relu : plus rien de connecté, la page des connectées rend la main au catalogue.
  function apres(relu: EtatAccueil | null, l: ServeurOutils[] | null) {
    const comptesBranches = (relu ?? etat)?.comptes.some((c) => (c.etat === "branche" || c.etat === "a_rebrancher") && (SERVICES as readonly string[]).includes(c.service));
    const outilsBranches = (l ?? liste).some((x) => x.etat !== "non_branche");
    if (!comptesBranches && !outilsBranches) setVue((v) => (v.ou === "connectees" ? { ou: "catalogue" } : v));
  }


  const appli = vue.ou === "appli" && vue.id ? parId(vue.id) : undefined;
  const agit = appli?.genre === "compte" && appli.etat === "actif" && !!etat?.comptes.find((c) => c.service === appli.id)?.agir;
  // L'application de la page n'est plus nulle part (déconnectée hors de la page chargée du catalogue) : retour à la vue d'où l'on venait.
  const perdue = vue.ou === "appli" && !appli;
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- la vue suit les listes relues
    if (perdue) setVue((v) => ({ ou: v.parent === "connectees" && connectees.length ? "connectees" : "catalogue" }));
  }, [perdue, connectees.length]);
  const retourVue = () => setVue({ ou: vue.parent ?? "catalogue" });
  const DEFILE = "-mx-3 min-h-0 flex-1 overflow-y-auto px-3 pb-7 [scrollbar-color:var(--c-trait)_transparent] [scrollbar-width:thin] @max-[700px]:pb-4";

  return (
    <div className={`flex min-h-0 flex-1 flex-col pt-1 text-[15px] leading-[22px] text-c-texte-2 ${connexion || cleOuverte || demande || accepter ? "invisible" : ""}`} data-testid="applications">
      {note && (
        <p role="status" className="m-0 mb-3 flex-none text-[14px] text-c-texte-2">
          {note}
        </p>
      )}
      {vue.ou === "catalogue" && (
        <>
          <div className="flex flex-none items-center gap-2.5 pb-3 @max-[700px]:flex-wrap @max-[700px]:gap-x-2.5 @max-[700px]:gap-y-1">
            <label className="relative flex h-12 min-w-0 flex-1 items-center gap-2.5 rounded-[30px] bg-c-carte px-[18px] text-c-texte-3 @max-[700px]:basis-full">
              <IconeClone nom="chercher" className="size-[18px]" />
              <input
                type="text"
                autoComplete="off"
                aria-label={TC.applis.chercher}
                value={q}
                onChange={(x) => {
                  setQ(x.target.value);
                  // Une autre requête : les résultats de la précédente ne restent pas.
                  setTrouvees(null);
                  setRechercheEnPanne(false);
                }}
                className="h-full min-w-0 flex-1 border-0 bg-transparent text-[15px] text-c-texte outline-none"
              />
              {/* Le texte d'attente : la phrase longue à l'ordinateur, la courte au téléphone (Julien, PR #613). */}
              {!q && (
                <span aria-hidden className="pointer-events-none absolute inset-y-0 right-[18px] left-[46px] flex items-center truncate text-[15px] text-c-texte-3">
                  <span className="truncate @max-[700px]:hidden">{TC.applis.rechercher(nb(ANNONCE))}</span>
                  <span className="hidden truncate @max-[700px]:inline">{TC.applis.rechercherCourt}</span>
                </span>
              )}
            </label>
            {connectees.length > 0 && (
              <button
                type="button"
                aria-pressed="false"
                onClick={() => setVue({ ou: "connectees" })}
                className="inline-flex h-12 flex-none cursor-pointer items-center gap-2.5 rounded-[30px] border-0 bg-transparent pr-3 pl-2.5 text-[14.5px] whitespace-nowrap text-c-texte-2 hover:bg-c-carte hover:text-c-texte @max-[700px]:-ml-2.5 @max-[700px]:h-10"
              >
                <span className="flex">
                  {connectees.slice(0, 4).map((e, i) => (
                    <span key={e.id} className={`rounded-[9px] shadow-[0_0_0_2px_var(--c-fond)] ${i ? "-ml-2" : ""}`}>
                      <Tuile carte={carteDe(e)} petite />
                    </span>
                  ))}
                </span>
                {TC.applis.connectees(connectees.length)}
                <IconeClone nom="chevronDroite" className="size-4" />
              </button>
            )}
          </div>
          <div className={DEFILE}>
            {t ? (
              rechercheEnPanne ? (
                resultats.length > 0 && (
                  <div className={`${GRILLE} mt-5`}>
                    {resultats.map((e) => (
                      <Ligne key={e.id} e={e} ouvrir={() => ouvrir(e)} agir={() => agir(e)} />
                    ))}
                  </div>
                )
              ) : trouvees === null ? null : (
                <Section titre={TC.applis.nApplications(nb(resultats.length), resultats.length)}>
                  <div className={GRILLE}>
                    {resultats.map((e) => (
                      <Ligne key={e.id} e={e} ouvrir={() => ouvrir(e)} agir={() => agir(e)} />
                    ))}
                  </div>
                </Section>
              )
            ) : (
              recommandees.length > 0 && (
                <Section titre={TC.applis.recommande} voir={!tout && recommandees.length > 6 ? { texte: TC.applis.afficherLes(nb(recommandees.length)), faire: () => setTout(true) } : undefined}>
                  <div className={GRILLE}>
                    {(tout ? recommandees : recommandees.slice(0, 6)).map((e) => (
                      <Ligne key={e.id} e={e} ouvrir={() => ouvrir(e)} agir={() => agir(e)} />
                    ))}
                  </div>
                  {tout && <div ref={bas} className="h-px" />}
                </Section>
              )
            )}
            {/* La recherche du catalogue en panne : les correspondances locales restent, la panne se dit en plus. */}
            {t && rechercheEnPanne ? (
              <p role="status" className="my-10 text-center text-c-texte-3">
                {TC.erreurGenerale}
              </p>
            ) : (
              ((t && trouvees !== null && resultats.length === 0) || (!t && recommandees.length === 0)) && <p className="my-10 text-center text-c-texte-3">{TC.applis.aucune}</p>
            )}
          </div>
        </>
      )}
      {vue.ou === "connectees" && (
        <div className={`${DEFILE} flex flex-col`}>
          <Retour texte={TC.applis.retour} faire={() => setVue({ ou: "catalogue" })} />
          <h2 className="mt-0.5 mb-[18px] text-[22px] leading-7 font-medium tracking-[-0.5px] text-c-texte">{TC.applis.titreConnectees}</h2>
          <div className={GRILLE}>
            {connectees.map((e) => (
              <Ligne key={e.id} e={e} deconnecter ouvrir={() => ouvrir(e, "connectees")} agir={() => setDemande(e)} />
            ))}
          </div>
        </div>
      )}
      {vue.ou === "appli" && appli && (
        <div className={`${DEFILE} flex flex-col`} data-testid={`page-${appli.id}`}>
          <Retour texte={TC.applis.retour} faire={retourVue} />
          <div className="flex items-center gap-4 @max-[700px]:flex-wrap @max-[700px]:gap-y-3">
            <Tuile carte={carteDe(appli)} grande blanche />
            <div className="flex min-w-0 flex-1 flex-col gap-0.5 @max-[700px]:basis-[calc(100%-80px)]">
              <h2 className="m-0 text-[24px] leading-8 font-medium tracking-[-0.6px] [overflow-wrap:anywhere] text-c-texte @max-[700px]:text-[22px] @max-[700px]:leading-7">
                {appli.nom}
                <Verifie grand />
              </h2>
              {appli.etat === "actif" && appli.compte && (
                <span className="flex items-center gap-1 text-[13.5px] leading-[19px] [overflow-wrap:anywhere] text-c-texte-2">
                  <IconeClone nom="coche" className="size-3.5" />
                  {appli.compte}
                </span>
              )}
            </div>
            {/* Les actions de l'en-tête : « Déconnecter » à gauche, l'action pleine à droite (Reconnecter, Connecter, ou
                « Autoriser les actions » sur un compte Google ou Microsoft en lecture seule, décision de Julien, PR #613). */}
            <div className="flex flex-none flex-wrap items-start justify-end gap-2.5 @max-[700px]:basis-full">
              {branchee(appli) && (
                <button type="button" onClick={() => setDemande(appli)} className="inline-flex h-9 flex-none cursor-pointer items-center rounded-[40px] border-0 bg-c-champ px-3 text-[14px] font-medium whitespace-nowrap text-c-texte hover:bg-c-trait">
                  {TC.deconnecter}
                </button>
              )}
              {!branchee(appli) || appli.etat === "a_rebrancher" ? (
                <button type="button" onClick={() => connecter(appli)} className={`${BOUTON} gap-2`}>
                  <IconeClone nom="prise" className="size-3.5" />
                  {appli.etat === "a_rebrancher" ? TC.reconnecter : TC.connecter}
                </button>
              ) : (
                appli.genre === "compte" && appli.etat === "actif" && !agit && <BrancherCompte service={appli.id} ecriture libelle={TC.autoriserActions} />
              )}
            </div>
          </div>
          {agit && <p className="mt-[18px] mb-0 text-[14.5px] leading-[21px] text-c-texte-2">{TC.brancheAgir(appli.nom)}</p>}
          {appli.description && <p className="mt-[18px] mb-0 text-[15px] leading-6 text-c-texte-2">{appli.description}</p>}
          {/* Une liste d'outils qui a changé et attend l'accord : pas encore dans la toile, gardée pour ne pas retirer ce geste. */}
          {appli.serveur?.changements && <ChangementsOutils s={appli.serveur} accepter={() => setAccepter(appli)} />}
          <h3 className="mt-7 mb-2 ml-3.5 flex items-baseline gap-1.5 text-[13px] leading-[18px] font-medium text-c-texte-3">{TC.applis.informations}</h3>
          <div className="flex flex-col gap-0.5 rounded-[18px] bg-c-carte p-1.5">
            <div className="flex justify-between gap-5 p-3 text-[14.5px] leading-[21px]">
              <span className="text-c-texte">{TC.applis.connexion}</span>
              <span className="text-right text-c-texte-2">
                {appli.genre === "cle" ? TC.applis.cleApi : TC.applis.avecCompte(appli.genre === "compte" ? TC.fournisseurs[fournisseurDe(appli.id)] : appli.nom)}
              </span>
            </div>
          </div>
        </div>
      )}

      <FenetreConnexion
        key={connexion?.id ?? ""}
        ouvert={!!connexion}
        fermer={() => setConnexion(null)}
        carte={connexion ? carteDe(connexion) : { service: "", nom: "" }}
        attente={attente}
        accord={
          connexion && (connexion.id === "gmail" || connexion.id === "outlook") ? (
            <>
              {TC.accordBoite}{" "}
              <a href={LIENS_LEGAUX.confidentialite} target="_blank" rel="noopener noreferrer" className="text-c-texte underline underline-offset-[3px]">
                {TC.politiqueConfidentialite}
              </a>
            </>
          ) : undefined
        }
        continuer={() => void continuer()}
      />
      {cle && (
        <FenetreCle
          ouvert={cleOuverte}
          fermer={() => setCleOuverte(false)}
          service={cle.e.id}
          nom={cle.e.nom}
          tuile={<Tuile carte={carteDe(cle.e)} grande />}
          champs={cle.e.serveur?.champs}
          accord={!!cle.e.serveur?.accord}
          depuis="reglages"
          avisInitial={cle.avis}
          apres={relire}
        />
      )}
      <Confirmer
        question={demande ? (demande.genre === "compte" ? TC.debrancherConfirmer(TC.fournisseurs[fournisseurDe(demande.id)]) : TC.applis.deconnecterQuestion(demande.nom)) : ""}
        action={TC.deconnecter}
        planche
        ouvert={!!demande}
        fermer={() => setDemande(null)}
        faire={async () => {
          if (demande) await deconnecter(demande);
        }}
      />
      <Confirmer
        question={accepter ? TC.accepterListeConfirmer(accepter.nom) : ""}
        action={TC.accepter}
        ouvert={!!accepter}
        fermer={() => setAccepter(null)}
        faire={async () => {
          if (!accepter?.serveur?.changements) return;
          const r = await poster("/api/clone/outils/geste", { geste: "accepter", id: accepter.id, empreinte: accepter.serveur.changements.empreinte });
          if (!r.ok && r.corps.erreur !== "") setNote(typeof r.corps.erreur === "string" ? r.corps.erreur : TC.erreurGenerale);
          await relire();
        }}
      />
    </div>
  );
}
