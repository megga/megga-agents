"use client";

import { usePathname, useRouter } from "next/navigation";
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { FenetrePreuve } from "@/components/compte/preuve";
import type { Brouillon } from "@/lib/clone-accueil";
import { type Apercu, type Carte, causeEnMots, estArchive, estEtiquette, estEvenement, estMail, estModification, estReponse, estTiers, groupe, phrase, plage, valeurArgument, verbe } from "@/lib/clone-validation";
import { type Facteurs, PREUVE_MS } from "@/lib/preuve";
import { TC } from "@/lib/textes-clone";
import { cadre, Confirmer, ETEINT, lireJson, OCCUPE, PLEIN, poster, useRelecture } from "../gestes";
import { CarteBrouillon, PreparerBrouillons } from "./brouillons";

// La file « À valider » (lot C4.1, docs/clone-agent/05) : chaque carte dit l'action, ce qui l'a provoquée et l'aperçu exact
// de ce qui partira. Oui fait partir l'action ; le texte d'un mail se corrige sur place avant (modifier) ; Écarter l'écarte.
// Un genre d'action déjà sûr se valide en lot, jamais pendant qu'une de ses cartes est corrigée ou en route. Valider et
// Écarter s'appliquent au clic, comme dans la toile (règle de Julien du 26.11.2026 : le bouton poussé est la réponse). Un
// engagement hors du plancher se confirme (la règle garde la confirmation pour ce qui paie ou supprime), comme l'annulation
// d'un envoi. Au plancher (payer, signer, supprimer... : la carte le dit, plancher), le bouton porte le cadenas de la toile
// et la porte attend une preuve d'identité récente, qui tient lieu de confirmation : le clic ouvre la fenêtre de la preuve,
// sur les facteurs lus à l'instant (la clé d'accès ou le code de l'application ; un compte qui n'a ni l'une ni l'autre, un
// code reçu à son courriel, Q6 de l'audit), puis le geste repart seul, avec la session de la porte renouvelée. Comme la
// toile (`prouve`), une preuve donnée dans À valider il y a moins de 10 minutes n'est pas redemandée ; celle d'un autre
// écran ou de la connexion ne compte pas : pendant ces 10 minutes, une carte au plancher qui vient de prendre la place d'une
// autre attend un instant avant d'accepter un clic (un clic de trop ne paie jamais). Un refus de la porte faute de preuve
// ouvre aussi la fenêtre. Une carte partie avec le focus le passe à la suivante. À la suite, les brouillons du premier service (Q12 de l'audit) : une panne de la porte les
// tait, la file reste.

/**
 * La dernière preuve donnée dans À valider (la toile, `prouve`, posée par sa seule fenêtre) : pendant 10 minutes, une carte
 * au plancher part au clic sans la redemander.
 */
let preuveIci = 0;
/** Après le départ d'une carte, le temps qu'une autre prenne sa place sous le pointeur : une carte au plancher attend. */
const REMONTEE_MS = 600;

export function EcranAValider({
  initial,
  brouillons: brouillonsInitiaux = null,
  facteurs = { cle: false, code: false },
  cloneAttend = false,
}: {
  initial: Carte[];
  brouillons?: Brouillon[] | null;
  facteurs?: Facteurs;
  /** Le clone attend (lot 3 de l'audit, 3.5) : rien ne part, « Valider » et « Tout valider » sont éteints. */
  cloneAttend?: boolean;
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
  const [liste, setListe] = useState<Carte[]>(initial);
  const [brouillons, setBrouillons] = useState<Brouillon[] | null>(brouillonsInitiaux);
  // Le lot en route : ses boutons attendent la réponse de la porte.
  const [lotEnRoute, setLotEnRoute] = useState<string | null>(null);
  const [note, setNote] = useState<string | null>(null);
  const [corrigees, setCorrigees] = useState<Set<number>>(new Set());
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
  const relire = useRelecture<Carte[]>("/api/clone/a-valider", setListe);
  const relireBrouillons = useRelecture<Brouillon[]>("/api/clone/brouillons", setBrouillons);
  const corriger = useCallback((id: number, oui: boolean) => setCorrigees((s) => basculer(s, id, oui)), []);
  const occuper = useCallback((id: number, oui: boolean, mail: boolean) => {
    setEnRoute((s) => basculer(s, id, oui));
    setMailsEnRoute((s) => basculer(s, id, oui && mail));
  }, []);
  const mailEnRoute = mailsEnRoute.size > 0;
  // Une carte partie avec le focus (son bouton, son texte) l'emporterait : il passe à la carte venue à sa place (ou à la
  // dernière), jamais à un bouton, qu'une touche de trop ferait partir.
  const cartes = useRef<HTMLDivElement>(null);
  const partie = useCallback((rang: number) => {
    requestAnimationFrame(() => {
      const actif = document.activeElement;
      if (actif && actif !== document.body) return;
      const restantes = cartes.current?.querySelectorAll<HTMLElement>("[data-carte]");
      if (restantes?.length) restantes[Math.min(rang, restantes.length - 1)].focus({ preventScroll: true });
    });
  }, []);
  // L'heure du dernier départ d'une carte : celle qui remonte à sa place attend un instant avant d'accepter un clic.
  const departLe = useRef(0);
  const vues = useRef<number[]>([]);
  useEffect(() => {
    if (vues.current.some((id) => !liste.some((c) => c.id === id))) departLe.current = Date.now();
    vues.current = liste.map((c) => c.id);
  }, [liste]);
  const stable = useCallback(() => Date.now() - departLe.current >= REMONTEE_MS, []);
  // Les genres sûrs et connus qui ont au moins deux cartes : une seule se valide sur sa carte.
  const lots = new Map<string, Carte[]>();
  for (const c of liste) if (c.lot && TC.genresAction[groupe(c)]) lots.set(groupe(c), [...(lots.get(groupe(c)) ?? []), c]);
  const enLot = [...lots].filter(([, l]) => l.length > 1);
  const validerLot = async (g: string, l: Carte[]) => {
    if (cloneAttend || lotEnRoute !== null || l.some((c) => enRoute.has(c.id))) return;
    setNote(null);
    setLotEnRoute(g);
    try {
      const [domaine, genre] = g.split(":");
      const ids = l.map((c) => c.id);
      const r = await poster("/api/clone/a-valider", { geste: "lot", domaine, genre, ids });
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
  return (
    <>
      {!liste.length && !brouillons?.length && <p className="text-[14px] text-muted-ink">{TC.rienAValider}</p>}
      {enLot.map(([g, l]) => (
        <div key={g} className="flex items-center justify-between gap-3 rounded-[18px] bg-c-carte p-4 text-c-texte @max-[700px]:p-3.5" data-testid={`lot-${g}`}>
          <b className="min-w-0 truncate font-medium">{TC.genresAction[g]}</b>
          <button
            type="button"
            className={`${PLEIN} ${cloneAttend ? ETEINT : OCCUPE}`}
            disabled={l.some((c) => corrigees.has(c.id))}
            aria-disabled={cloneAttend || lotEnRoute !== null || l.some((c) => enRoute.has(c.id))}
            aria-label={`${TC.toutValider(l.length)}\u00a0: ${TC.genresAction[g]}`}
            onClick={() => void validerLot(g, l)}
          >
            {TC.toutValider(l.length)}
          </button>
        </div>
      ))}
      {/* La note, une zone d'état toujours là (annoncée quand elle change) ; l'annulation d'un envoi, à côté. */}
      <div className={note || envoi !== null ? "flex flex-wrap items-center gap-3" : "sr-only"}>
        <p role="status" className={note ? "m-0 text-[14px] text-muted-ink" : "sr-only"}>
          {note}
        </p>
        {envoi !== null && (
          <button
            type="button"
            aria-disabled={mailEnRoute}
            className={`text-[14px] font-medium text-c-texte hover:underline ${OCCUPE}`}
            onClick={() => !mailEnRoute && setAnnuler(envoi.id)}
            data-testid="annuler-envoi"
          >
            {TC.annulerEnvoi}
          </button>
        )}
      </div>
      <div ref={cartes} className="contents">
        {liste.map((c, i) => (
          <CarteAValider
            key={c.id}
            carte={c}
            rang={i}
            partie={partie}
            stable={stable}
            bloquee={lotEnRoute !== null && !!c.lot && groupe(c) === lotEnRoute}
            eteinte={cloneAttend}
            occuper={occuper}
            facteurs={facteurs}
            relire={relire}
            signaler={(t, e) => {
              setNote(t);
              // Un nouvel envoi remplace le précédent ; un autre geste laisse l'annulation en place.
              if (e) setEnvoi(e);
            }}
            corriger={corriger}
          />
        ))}
      </div>
      {brouillons?.map((b) => (
        <CarteBrouillon key={`${b.id}-${b.etat}`} brouillon={b} relire={relireBrouillons} />
      ))}
      {brouillons && <PreparerBrouillons relire={relireBrouillons} eteint={cloneAttend} />}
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
    </>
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

/** Ce qui partira, hors du texte d'un mail : à qui, l'objet ; quand, les invités ; l'étiquette ; avant et après. */
export function ApercuFixe({ apercu: a }: { apercu: Apercu }) {
  if (estMail(a))
    return (
      <>
        {/* Sans nom confirmé, l'action dit déjà l'adresse. */}
        {a.a.nom && <Ligne nom={TC.a}>{a.a.adresse}</Ligne>}
        <Ligne nom={TC.objet}>{a.sujet}</Ligne>
      </>
    );
  if (estArchive(a)) return a.mail ? <Ligne nom={TC.objet}>{a.mail.sujet}</Ligne> : null;
  if (estEvenement(a))
    return (
      <>
        <Ligne nom={TC.quand}>{plage(a.debut, a.fin)}</Ligne>
        {a.avec.length > 0 && <Ligne nom={TC.invites}>{a.avec.map((x) => x.adresse).join(", ")}</Ligne>}
      </>
    );
  if (estEtiquette(a))
    return (
      <>
        <Ligne nom={TC.etiquette}>{a.etiquette}</Ligne>
        {a.mail && <Ligne nom={TC.objet}>{a.mail.sujet}</Ligne>}
      </>
    );
  if (estModification(a)) {
    const ev = a.evenement;
    // Une heure vraiment changée : avant et après ; un titre vraiment changé : le nouveau (la phrase dit l'ancien).
    const changeHeure = !!(a.debut && a.fin) && (!ev || plage(ev.debut, ev.fin) !== plage(a.debut!, a.fin!));
    const nouveauTitre = a.titre && a.titre !== ev?.titre ? a.titre : null;
    return (
      <>
        {nouveauTitre && <Ligne nom={TC.nouveauTitre}>{nouveauTitre}</Ligne>}
        {ev && changeHeure && <Ligne nom={TC.avant}>{plage(ev.debut, ev.fin)}</Ligne>}
        {changeHeure && <Ligne nom={TC.apres}>{plage(a.debut!, a.fin!)}</Ligne>}
        {ev && !changeHeure && <Ligne nom={TC.quand}>{plage(ev.debut, ev.fin)}</Ligne>}
        {ev && ev.avec.length > 0 && <Ligne nom={TC.invites}>{ev.avec.join(", ")}</Ligne>}
      </>
    );
  }
  if (estReponse(a)) return a.evenement ? <Ligne nom={TC.quand}>{plage(a.evenement.debut, a.evenement.fin)}</Ligne> : null;
  // Un appel tiers : chaque argument, tel qu'il partira ; la phrase dit déjà le service et l'outil.
  if (estTiers(a)) return Object.entries(a.arguments).map(([k, v]) => <Ligne key={k} nom={k} brut>{valeurArgument(v)}</Ligne>);
  return null;
}

function CarteAValider({
  carte: c,
  rang,
  partie,
  stable,
  bloquee,
  eteinte,
  occuper,
  facteurs,
  relire,
  signaler,
  corriger,
}: {
  carte: Carte;
  /** Sa place dans la file, et ce qu'en fait la file quand elle part avec le focus. */
  rang: number;
  partie: (rang: number) => void;
  /** Faux juste après le départ d'une carte : celle-ci vient peut-être de remonter sous le pointeur (au plancher, elle attend). */
  stable: () => boolean;
  /** Son lot est en route : la carte attend, sans geste ni correction. */
  bloquee: boolean;
  /** Le clone attend : « Valider » est éteint, « Écarter » reste. */
  eteinte: boolean;
  occuper: (id: number, oui: boolean, mail: boolean) => void;
  facteurs: Facteurs;
  relire: () => Promise<unknown>;
  signaler: (t: string | null, envoi?: { id: number; part: number }) => void;
  corriger: (id: number, oui: boolean) => void;
}) {
  const router = useRouter();
  const corps = estMail(c.apercu) ? c.apercu.corps : null;
  const [texte, setTexte] = useState(corps ?? "");
  // Le geste en route : les deux boutons attendent la réponse de la porte.
  const [occupe, setOccupe] = useState(false);
  const [souci, setSouci] = useState<string | null>(null);
  // Le plancher : la fenêtre de la preuve d'identité, ouverte au clic, ou sur le refus de la porte avec les facteurs qu'elle
  // vient de lire.
  const [preuve, setPreuve] = useState(false);
  const [facteursLus, setFacteursLus] = useState<Facteurs | null>(null);
  // Un engagement hors du plancher : sa confirmation.
  const [confirmer, setConfirmer] = useState(false);
  const modifie = corps !== null && texte !== corps;
  // Partie avec le focus en elle (avant que le DOM ne l'ôte) : la file le passe à la suivante. Sa place, lue au départ.
  const racine = useRef<HTMLDivElement>(null);
  const place = useRef({ rang, partie });
  useEffect(() => {
    place.current = { rang, partie };
  });
  useLayoutEffect(() => {
    const el = racine.current;
    const p = place;
    return () => {
      if (el?.contains(document.activeElement)) p.current.partie(p.current.rang);
    };
  }, []);
  const cause = causeEnMots(c.cause, c.apercu);
  const attend = occupe || bloquee;
  const aConfirmer = c.genre === "engager" && !c.plancher;
  // apresPreuve : le geste repart seul après la preuve d'identité ; un second refus se dit, sans rouvrir la fenêtre.
  const agir = async (g: "oui" | "non", apresPreuve = false) => {
    if (attend) return;
    signaler(null);
    setSouci(null);
    setOccupe(true);
    occuper(c.id, true, estMail(c.apercu));
    try {
      const decision = g === "non" ? "non" : modifie ? "modifier" : "oui";
      const r = await poster("/api/clone/a-valider", { geste: decision, id: c.id, ...(decision === "modifier" ? { corps: texte } : {}) });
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
          corriger(c.id, false);
          await relire();
        } else {
          setSouci(erreur);
          // Une panne (le délai dépassé) : l'action a pu partir chez le clone ; la file relue le dit.
          if (erreur === TC.erreurGenerale) await relire();
        }
        return;
      }
      corriger(c.id, false);
      // Un mail parti chez Gmail attend dans sa fenêtre : il s'annule depuis l'écran.
      if (Number.isInteger(r.corps.envoi)) {
        const part = Date.parse(String(r.corps.part ?? ""));
        signaler(TC.envoiEnCours, { id: r.corps.envoi as number, part: Number.isNaN(part) ? Date.now() + 20_000 : part });
      }
      await relire();
    } finally {
      setOccupe(false);
      occuper(c.id, false, false);
    }
  };
  const valider = async () => {
    if (attend || eteinte) return;
    setSouci(null);
    if (c.plancher) {
      // Au plancher, la preuve tient lieu de confirmation : sauf une preuve donnée ici il y a moins de 10 minutes (la toile).
      if (Date.now() - preuveIci >= PREUVE_MS) {
        // Les facteurs lus à l'instant : une clé posée ou retirée ailleurs depuis l'ouverture de la page compte.
        setOccupe(true);
        const f = await lireJson<{ facteurs?: Facteurs }>("/api/clone/preuve");
        setOccupe(false);
        if (f?.facteurs) setFacteursLus(f.facteurs);
        return setPreuve(true);
      }
      // Elle partirait d'un seul clic : venue à l'instant sous le pointeur, elle attend.
      if (!stable()) return;
    }
    if (aConfirmer) return setConfirmer(true);
    void agir("oui");
  };
  return (
    // Le focus y revient quand la carte d'avant est partie (tabIndex -1 : jamais au tabulateur) ; un fin liseré au clavier
    // seulement (html.souris : jamais après un clic, même quand le navigateur prend ce focus pour un focus clavier).
    <div
      ref={racine}
      className={`${cadre} outline-none [html:not(.souris)_&:focus-visible]:shadow-[inset_0_0_0_var(--fin)_var(--c-texte-3)]`}
      data-testid={`carte-${c.id}`}
      data-carte
      tabIndex={-1}
      role="group"
      aria-label={phrase(c.apercu)}
    >
      <div className="flex flex-col gap-0.5">
        <b className="min-w-0 text-[15px] font-medium">{phrase(c.apercu)}</b>
        {cause && (
          <span className="min-w-0 text-[14px] text-muted-ink" data-testid="cause">
            {cause}
          </span>
        )}
      </div>
      <div className="flex flex-col gap-1.5">
        <ApercuFixe apercu={c.apercu} />
      </div>
      {corps !== null && (
        <textarea
          value={texte}
          readOnly={attend}
          aria-label={phrase(c.apercu)}
          maxLength={20000}
          rows={Math.min(14, Math.max(5, texte.split("\n").length + 1))}
          onChange={(e) => {
            setTexte(e.target.value);
            corriger(c.id, e.target.value !== corps);
          }}
          className="w-full resize-y rounded-[10px] border-0 bg-c-fond px-3.5 py-3 text-[15px] leading-6 text-c-texte outline-none focus-visible:shadow-[inset_0_0_0_var(--fin)_var(--c-texte-3)]"
        />
      )}
      {/* Chez Gmail, la signature discrète part avec le texte (lot C4.2) : l'aperçu la montre, telle quelle. */}
      {estMail(c.apercu) && c.apercu.signature && <Ligne nom={TC.signature}>{c.apercu.signature}</Ligne>}
      <span role="status" className={souci ? "text-[14px] text-c-texte-2" : "sr-only"}>
        {souci}
      </span>
      {/* Le geste à droite, « Écarter » discret à gauche (règle de Julien du 27.11.2026). « Écarter » : jamais « Refuser », qui se lirait « décliner » sur une invitation. */}
      <div className="flex flex-wrap-reverse items-center justify-end gap-2.5">
        <button type="button" aria-disabled={attend} className={`mr-auto text-[14px] font-medium text-c-texte-2 hover:text-c-texte ${OCCUPE}`} onClick={() => void agir("non")}>
          {TC.ecarter}
        </button>
        <button
          type="button"
          aria-disabled={attend || eteinte}
          className={`${PLEIN} ${eteinte ? ETEINT : OCCUPE}`}
          disabled={corps !== null && !texte.trim()}
          onClick={() => void valider()}
        >
          {c.plancher && <Cadenas />}
          {verbe(c.apercu)}
        </button>
      </div>
      <Confirmer question={TC.engagerConfirmer} action={verbe(c.apercu)} ouvert={confirmer} fermer={() => setConfirmer(false)} faire={() => agir("oui")} />
      <FenetrePreuve
        sous={phrase(c.apercu)}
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
    </div>
  );
}

/** Le cadenas de la toile (Iconly Bulk), sur le bouton d'une action au plancher : la preuve d'identité y tient lieu de confirmation. */
function Cadenas() {
  return (
    <svg viewBox="0 0 24 24" className="size-[18px] flex-none" fill="currentColor" aria-hidden="true" focusable="false">
      <g transform="translate(3.5 2)">
        <path
          d="M12.731,13.286H4.269A4.227,4.227,0,0,1,0,9.112V4.175A4.227,4.227,0,0,1,4.269,0h8.463A4.227,4.227,0,0,1,17,4.175V9.112A4.227,4.227,0,0,1,12.731,13.286ZM8.5,4.67a.875.875,0,0,0-.884.865V7.741a.889.889,0,0,0,1.778,0V5.535A.881.881,0,0,0,8.5,4.67Z"
          transform="translate(0 6.714)"
        />
        <path
          d="M11.045,5.4V6.867a4.153,4.153,0,0,0-1.118-.149h-.66V5.4A3.7,3.7,0,0,0,5.528,1.739a3.707,3.707,0,0,0-3.75,3.637V6.718h-.65A3.817,3.817,0,0,0,0,6.877V5.4A5.467,5.467,0,0,1,5.507,0a5.461,5.461,0,0,1,5.538,5.4"
          transform="translate(2.977 0)"
          opacity="0.4"
        />
      </g>
    </svg>
  );
}
