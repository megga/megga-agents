"use client";

import { useCallback, useContext, useEffect, useRef, useState, useSyncExternalStore } from "react";
import { useAgents, VisageAgent } from "@/components/clone/agents";
import { enteteCompte } from "@/components/clone/compte-onglet";
import { VisageClone } from "@/components/clone/mascotte";
import { type MenuLigne, type Ouverture, SANS_MENU_SYSTEME_TEL, useMenuContexte } from "@/components/clone/menu-contexte";
import { type AgentVu, PREMIER } from "@/lib/clone-agents";
import { eclater } from "@/lib/clone-cible";
import { dateDe, parJour } from "@/lib/clone-fil";
import { type LigneMenu, lignesDeFait, textesMenuJournal } from "@/lib/clone-menu";
import { heureLocaleEnMots, tacheDe } from "@/lib/clone-routines";
import { type TacheEnCours, tacheEnCoursDe } from "@/lib/clone-taches";
import { causeEnMots, estMail, etatLigne, lienSur, type LigneJournal, phrase, serviceDe, textePartie, texteParti } from "@/lib/clone-validation";
import { TC } from "@/lib/textes-clone";
import { ApercuFixe, LogoOutil } from "../a-valider/ecran";
import { BTN2 } from "../a-valider/styles";
import { lireFuseau, rien } from "../argent-commun";
import { Confirmer, lireJson, poster } from "../gestes";
import { CIBLE_MS, JournalCible } from "./cible";

// Le journal du clone (lots C4.1 et C4.2, docs/clone-agent/05), selon la planche Journal de la toile, vue « Fait » : les
// actions rangées par journée (l'intitulé du jour, `.groupe-jour`), chacune sur une ligne avec le logo de son outil, sa
// phrase et son heure (`.fait-ligne`) ; ouverte, ce qui l'a provoquée, ce qui partait et le lien vers l'objet chez Google.
// Un mail encore dans sa fenêtre s'annule d'ici. Le texte d'un mail n'est montré que s'il est vraiment parti. La console dit
// aussi le résultat de chaque action, sous sa phrase, à la manière de l'état d'une routine de la planche (`.rt-etat`,
// caché quand la ligne est ouverte : `.fait.ouvert .rt-etat`). « Voir » d'une routine (Prévu) ouvre les lignes de sa dernière
// tâche et referme les autres (la toile n'a qu'une ligne ouverte), amène la première au milieu de la vue et lui donne le focus
// (la toile ouvre la ligne sans défiler). La tâche d'une ligne est relue à la forme du clone (`tacheDe`) avant tout usage.
// La tâche qui tourne chez le clone est la première ligne d'aujourd'hui, comme la toile : la tête de son agent, ce qu'elle
// fait, « En cours » avec ses ondes ; ouverte, « Arrêter », sans confirmation (rien n'est supprimé ni payé). Arrêtée, elle
// dit « Arrêtée » jusqu'au prochain chargement. Elle est relue toutes les 15 s, chaque minute sans tâche, onglet visible ; finie, le journal se relit
// pour montrer ce qu'elle a fait. Les étapes et la confidentialité de la planche n'ont pas de
// source (la trace ne garde aucun texte) : la ligne ouverte n'a que son bouton. Au clic droit, à l'appui long au téléphone,
// le menu de la ligne (la toile, menuFait ; décision de Julien du 13.12.2026, issue 457) : Arrêter la tâche qui tourne,
// Annuler un mail encore dans sa fenêtre. Une ligne qui n'offre ni l'un ni l'autre garde le menu du système.

/** Le résultat d'une ligne dit en rouge, comme l'état d'une routine en panne (`.rt-etat.err`). */
const ROUGES = new Set(["echec"]);

/** La tâche en cours relue toutes les 15 s quand une ligne tourne, une fois sur quatre (chaque minute) sinon, onglet visible. */
const RELIRE_MS = 15_000;
const RELECTURE_SANS_TACHE = 4;

/** La tâche en cours relue : elle, null si rien ne tourne, undefined sur une panne (la ligne reste comme elle était). */
async function lireEnCours(): Promise<TacheEnCours | null | undefined> {
  const r = await fetch("/api/clone/taches", { cache: "no-store", headers: enteteCompte() }).catch(() => null);
  if (!r?.ok) return undefined;
  const v: unknown = await r.json().catch(() => undefined);
  return v === undefined ? undefined : tacheEnCoursDe(v);
}

/** Ce que « Fait » range par journée : une ligne du journal, ou la tâche en cours, datée de maintenant. */
type Element = { genre: "ligne"; l: LigneJournal; le: string } | { genre: "cours"; le: string };

export function EcranJournal({ lignes: initiales, comptes = [], enCours = null }: { lignes: LigneJournal[]; comptes?: readonly string[]; enCours?: TacheEnCours | null }) {
  const [lignes, setLignes] = useState<LigneJournal[]>(initiales);
  const [cours, setCours] = useState<TacheEnCours | null>(enCours);
  // La tâche que le titulaire vient d'arrêter : sa ligne dit « Arrêtée », sans bouton.
  const [arretee, setArretee] = useState<string | null>(null);
  const [arret, setArret] = useState(false);
  const { agents } = useAgents();
  const [annuler, setAnnuler] = useState<number | null>(null);
  const { ouvrir, appui, menu } = useMenuContexte();
  const [note, setNote] = useState<string | null>(null);
  // Le fuseau du titulaire, celui que son navigateur annonce : les journées et les heures sont les siennes. `lireFuseau`
  // rend « fuseau|année » : seule la première moitié est un fuseau (comme la conversation).
  const [fuseau = "UTC"] = useSyncExternalStore(rien, lireFuseau, () => "UTC").split("|");
  const { cible, publier } = useContext(JournalCible);
  const racine = useRef<HTMLDivElement>(null);
  // Les tâches de ces lignes, pour « Prévu » : « Voir » n'y paraît que si une ligne de la tâche est ici.
  useEffect(() => publier(new Set(lignes.flatMap((l) => tacheDe(l.tache) ?? []))), [lignes, publier]);
  const relire = useCallback(async () => {
    const l = await lireJson<LigneJournal[]>("/api/clone/journal");
    if (l) setLignes(l);
  }, []);
  // Une demande (« Voir » d'une routine, ou une ligne choisie dans la recherche) est servie une fois. Une ligne de la recherche
  // absente (arrivée depuis le chargement) fait relire le journal une fois, puis la demande est servie ou oubliée.
  const servie = useRef(0);
  const relue = useRef(0);
  useEffect(() => {
    if (!cible || servie.current === cible.n) return;
    if ("ligne" in cible && Date.now() - cible.t >= CIBLE_MS) {
      servie.current = cible.n;
      return;
    }
    // Comparées une à une : l'identifiant n'entre jamais dans un sélecteur.
    const toutes = [...(racine.current?.querySelectorAll("details") ?? [])];
    const visees = toutes.filter((d) => ("tache" in cible ? d.parentElement?.dataset.tache === cible.tache : d.parentElement?.dataset.testid === `journal-${cible.ligne}`));
    if (!visees.length) {
      if ("ligne" in cible && relue.current !== cible.n) {
        relue.current = cible.n;
        void relire();
      } else servie.current = cible.n;
      return;
    }
    servie.current = cible.n;
    for (const d of toutes) d.open = visees.includes(d);
    const premier = visees[0].querySelector<HTMLElement>("summary");
    if (!premier) return;
    premier.focus({ preventScroll: true });
    // Une ligne choisie dans la recherche ressort (sa ligne seule, comme la planche) ; celles d'une routine (« Voir ») viennent seulement au milieu.
    if ("ligne" in cible) {
      eclater(() => premier, 160);
      return;
    }
    premier.scrollIntoView({ block: "center", behavior: matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth" });
  }, [cible, lignes, relire]);
  // Un mail dans sa fenêtre : le journal se relit quand il part, pour dire Validé (ou Échec).
  const prochain = Math.min(...lignes.flatMap((l) => (l.sortie?.etat === "en_attente" && l.sortie.part ? [Date.parse(l.sortie.part)] : [])));
  useEffect(() => {
    if (!Number.isFinite(prochain)) return;
    const t = setTimeout(() => void relire(), Math.max(0, prochain - Date.now()) + 3000);
    return () => clearTimeout(t);
  }, [prochain, relire]);
  // La tâche en cours relue, onglet visible, toutes les 15 s quand une ligne tourne, toutes les minutes sinon, et au retour sur
  // l'onglet : une tâche lancée après le chargement (une routine à son heure, « Lancer maintenant », un autre onglet) paraît,
  // une autre prend la place de la précédente, une tâche finie part (arrêtée par le titulaire, sa ligne reste « Arrêtée ») et
  // le journal se relit pour montrer ce qu'elle a fait. `vue` : la dernière tâche que le clone a dite, pour ne réagir qu'à un
  // changement ; `ligneVue` : la ligne montrée, écrite aussi par l'arrêt au moment même.
  const vue = useRef<string | null>(enCours?.tache ?? null);
  const ligneVue = useRef({ cours, arretee });
  useEffect(() => {
    ligneVue.current = { cours, arretee };
  }, [cours, arretee]);
  useEffect(() => {
    let fini = false;
    let enVol = false;
    let tours = 0;
    const verifier = async () => {
      if (enVol || document.visibilityState !== "visible") return;
      enVol = true;
      const v = await lireEnCours();
      enVol = false;
      if (fini || v === undefined || (v?.tache ?? null) === vue.current) return;
      const avant = vue.current;
      vue.current = v?.tache ?? null;
      const { cours: c, arretee: a } = ligneVue.current;
      if (v) setCours(v);
      else if (c && c.tache !== a) setCours(null);
      if (avant) void relire();
    };
    const t = setInterval(() => {
      tours += 1;
      const { cours: c, arretee: a } = ligneVue.current;
      // Une ligne « Arrêtée » ne tourne plus : relue au rythme d'une page sans tâche.
      if ((c && c.tache !== a) || tours % RELECTURE_SANS_TACHE === 0) void verifier();
    }, RELIRE_MS);
    const auRetour = () => void verifier();
    document.addEventListener("visibilitychange", auRetour);
    return () => {
      fini = true;
      clearInterval(t);
      document.removeEventListener("visibilitychange", auRetour);
    };
  }, [relire]);
  // Un seul arrêt à la fois, même sur deux clics du même rendu.
  const arretEnVol = useRef(false);
  const arreter = async (t: TacheEnCours) => {
    if (arretEnVol.current) return;
    arretEnVol.current = true;
    setArret(true);
    setNote(null);
    const r = await poster("/api/clone/taches", { tache: t.tache });
    arretEnVol.current = false;
    setArret(false);
    if (!r.ok) return setNote(typeof r.corps.erreur === "string" ? r.corps.erreur : TC.erreurGenerale);
    if (r.corps.etat === "arretee") {
      ligneVue.current = { ...ligneVue.current, arretee: t.tache };
      return setArretee(t.tache);
    }
    // Rien à arrêter : elle venait de finir. Sa ligne part (si c'est encore elle), le journal montre ce qu'elle a fait ; la
    // relecture suivante ne relit pas le journal une seconde fois pour elle.
    if (vue.current === t.tache) vue.current = null;
    setCours((c) => (c?.tache === t.tache ? null : c));
    await relire();
  };
  /** Le menu d'une ligne qui offre un geste ; les lignes ne se calculent qu'à l'ouverture. */
  const menuDe = (titre: string, lignes: () => LigneMenu[]): MenuLigne => {
    const ouvrirIci = (e: Ouverture | React.MouseEvent) => ouvrir(e, titre, lignes());
    return { onContextMenu: ouvrirIci, onPointerDown: (e) => appui(e, ouvrirIci) };
  };
  const demanderAnnulation = (id: number) => {
    setNote(null);
    setAnnuler(id);
  };
  const zoneNote = note && (
    <p role="status" className="m-0 text-[14px] text-c-texte-2">
      {note}
    </p>
  );
  // Le Journal du premier jour (la toile, .vide-j) : la tête du clone et « Rien pour l'instant », au milieu de ce qui reste
  // de la colonne.
  if (!lignes.length && !cours)
    return (
      <>
        {zoneNote}
        <div className="flex flex-1 flex-col items-center justify-center gap-3 pb-16">
          <VisageClone place="milieu" className="size-24" />
          <p className="m-0 text-[24px] leading-[30px] font-medium text-c-texte">{TC.journalVide}</p>
        </div>
      </>
    );
  return (
    <div ref={racine} className="contents">
      {zoneNote}
      {parJour<Element>([...(cours ? [{ genre: "cours" as const, le: new Date().toISOString() }] : []), ...lignes.map((l) => ({ genre: "ligne" as const, l, le: l.le }))], fuseau).map((g) => (
        <section key={g.jour ?? ""} className="flex flex-col gap-0.5">
          {g.jour && (
            <h2 className="m-0 mb-1.5 ml-3 text-[13px] font-medium text-c-texte-3" suppressHydrationWarning>
              {g.jour}
            </h2>
          )}
          {g.lignes.map((x) => {
            if (x.genre === "cours")
              return (
                cours && (
                  <LigneEnCours
                    key={cours.tache}
                    tache={cours}
                    arretee={arretee === cours.tache}
                    occupe={arret}
                    arreter={() => void arreter(cours)}
                    menuDe={menuDe}
                    agent={cours.agent === PREMIER ? null : (agents?.find((a) => a.id === cours.agent) ?? null)}
                  />
                )
              );
            const l = x.l;
            const cause = causeEnMots(l.cause, l.apercu);
            const lien = l.sortie?.etat === "parti" ? lienSur(l.sortie.lien) : null;
            const d = dateDe(l.le);
            const etat = l.sortie && l.sortie.etat !== "parti" ? l.sortie.etat : l.resultat;
            // Un mail encore dans sa fenêtre : Annuler ; les autres lignes gardent le menu du système.
            const lm = l.sortie?.etat === "en_attente" ? menuDe(phrase(l.apercu), () => lignesDeFait({ annuler: () => demanderAnnulation(l.id) }, textesMenuJournal(TC))) : undefined;
            return (
              <div key={l.id} className="rounded-[14px] text-c-texte has-[details[open]]:bg-c-carte" data-testid={`journal-${l.id}`} data-tache={tacheDe(l.tache) ?? undefined}>
                <details>
                  <summary
                    onContextMenu={lm?.onContextMenu}
                    onPointerDown={lm?.onPointerDown}
                    className={`flex cursor-pointer list-none items-center gap-3.5 rounded-[14px] p-3 text-[15px] leading-[22px] hover:bg-c-carte [&::-webkit-details-marker]:hidden ${lm ? SANS_MENU_SYSTEME_TEL : ""}`}
                  >
                    <LogoOutil service={serviceDe(l, comptes)} petit />
                    <span className="flex min-w-0 flex-1 flex-col">
                      <span className="[overflow-wrap:anywhere]">{phrase(l.apercu)}</span>
                      <span className={`text-[13px] leading-[18px] in-[details[open]]:hidden ${ROUGES.has(etat) ? "text-c-rouge" : "text-c-texte-3"}`}>{etatLigne(l)}</span>
                    </span>
                    {d && (
                      <span className="flex-none text-[13px] text-c-texte-3 tabular-nums" suppressHydrationWarning>
                        {heureLocaleEnMots(d.getTime(), fuseau)}
                      </span>
                    )}
                  </summary>
                  <div className="flex flex-col gap-2 pr-4 pb-4 pl-[62px] text-[14px] leading-5 text-c-texte-2 @max-[700px]:pl-4">
                    {cause && <span>{cause}</span>}
                    <div className="flex flex-col gap-1.5 text-c-texte">
                      <ApercuFixe apercu={l.apercu} />
                    </div>
                    {estMail(l.apercu) && l.apercu.corps && textePartie(l) && (
                      // Parti chez Gmail, le texte avec sa signature, tel qu'il est parti.
                      <p className="m-0 text-[14.5px] leading-relaxed whitespace-pre-wrap text-c-texte">{texteParti(l.apercu)}</p>
                    )}
                    {lien && (
                      <a
                        href={lien}
                        target="_blank"
                        rel="noopener noreferrer"
                        aria-label={`${TC.ouvrir} : ${phrase(l.apercu)}`}
                        className="self-start font-medium text-c-texte underline underline-offset-2"
                      >
                        {TC.ouvrir}
                      </a>
                    )}
                  </div>
                </details>
                {l.sortie?.etat === "en_attente" && (
                  // La toile, .annuler : sous la ligne, aligné sur la phrase. Il reste visible ligne fermée : la fenêtre d'un
                  // envoi ne dure que quelques secondes.
                  <button
                    type="button"
                    aria-label={`${TC.annulerEnvoi} : ${phrase(l.apercu)}`}
                    className={`${BTN2} mb-4 ml-[62px] px-3.5! text-[13px]! @max-[700px]:ml-4`}
                    onClick={() => demanderAnnulation(l.id)}
                  >
                    {TC.annulerEnvoi}
                  </button>
                )}
              </div>
            );
          })}
        </section>
      ))}
      <Confirmer
        question={TC.annulerEnvoiConfirmer}
        action={TC.annulerEnvoi}
        renoncer={TC.laisserPartir}
        ouvert={annuler !== null}
        fermer={() => setAnnuler(null)}
        faire={async () => {
          const r = await poster("/api/clone/journal", { geste: "annuler", id: annuler });
          setNote(r.ok ? TC.envoiAnnule : typeof r.corps.erreur === "string" ? r.corps.erreur : TC.erreurGenerale);
          await relire();
        }}
      />
      {menu}
    </div>
  );
}

/**
 * La tâche en cours (la toile, Journal : la ligne `enCours`, `.heure.cours`, `.ondes`, `.annuler`) : la tête de son agent
 * dans la tuile blanche d'un logo, ce qu'elle fait, « En cours » et ses ondes ; ouverte, « Arrêter ». Arrêtée, « Arrêtée ».
 * `agent` : null pour le clone (sa tête), ou l'agent lu dans la liste (une tuile vide tant qu'elle n'est pas arrivée, ou
 * pour un agent supprimé pendant que sa tâche tourne : une autre tête serait fausse).
 */
function LigneEnCours({
  tache,
  agent,
  arretee,
  occupe,
  arreter,
  menuDe,
}: {
  tache: TacheEnCours;
  agent: AgentVu | null;
  arretee: boolean;
  occupe: boolean;
  arreter: () => void;
  /** Le menu du clic droit et de l'appui long : Arrêter, comme son bouton. */
  menuDe: (titre: string, lignes: () => LigneMenu[]) => MenuLigne;
}) {
  // Pendant que l'arrêt est en route, le menu n'offre rien (le bouton est éteint) : celui du système reste.
  const menu = menuDe(tache.quoi, () => (occupe ? [] : lignesDeFait({ arreter }, textesMenuJournal(TC))));
  const tuile = (
    <span aria-hidden="true" className="grid size-9 flex-none place-items-center overflow-hidden rounded-[9px] bg-white">
      {tache.agent === PREMIER ? <VisageClone className="size-[22px]" /> : agent && <VisageAgent agent={agent} className="size-[22px]" />}
    </span>
  );
  // Arrêtée, il n'y a rien à déplier (ni étapes ni bouton) : la ligne seule, comme une ligne fermée.
  if (arretee)
    return (
      <div className="flex items-center gap-3.5 rounded-[14px] p-3 text-[15px] leading-[22px] text-c-texte" data-testid="journal-en-cours">
        {tuile}
        <span className="min-w-0 flex-1 [overflow-wrap:anywhere]">{tache.quoi}</span>
        <span className="flex-none text-[13px] text-c-texte-3 tabular-nums">{TC.journalArretee}</span>
      </div>
    );
  return (
    <div className="rounded-[14px] text-c-texte has-[details[open]]:bg-c-carte has-[details[open]]:[--jr-sous:var(--c-carte)]" data-testid="journal-en-cours">
      <details>
        <summary
          onContextMenu={menu.onContextMenu}
          onPointerDown={menu.onPointerDown}
          className={`flex cursor-pointer list-none items-center gap-3.5 rounded-[14px] p-3 text-[15px] leading-[22px] hover:bg-c-carte hover:[--jr-sous:var(--c-carte)] [&::-webkit-details-marker]:hidden ${SANS_MENU_SYSTEME_TEL}`}
        >
          {tuile}
          <span className="min-w-0 flex-1 [overflow-wrap:anywhere]">{tache.quoi}</span>
          <span className="inline-flex flex-none items-center gap-2 text-[13px] text-c-texte-2 tabular-nums">
            <span className="jr-ondes" aria-hidden="true">
              <i style={{ height: 6 }} />
              <i style={{ height: 12 }} />
              <i style={{ height: 8 }} />
            </span>
            {TC.prevu.enCours}
          </span>
        </summary>
        <button
          type="button"
          aria-label={`${TC.arreter} : ${tache.quoi}`}
          aria-disabled={occupe}
          className={`${BTN2} mb-4 ml-[62px] px-3.5! text-[13px]! aria-disabled:cursor-default aria-disabled:bg-eteint-fond aria-disabled:text-eteint-texte @max-[700px]:ml-4`}
          onClick={arreter}
        >
          {TC.arreter}
        </button>
      </details>
    </div>
  );
}
