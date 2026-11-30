"use client";

import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import { FenetrePreuve } from "@/components/compte/preuve";
import { TS } from "@/lib/admin/textes-securite";
import type { Brouillon } from "@/lib/clone-accueil";
import { type Apercu, type Carte, causeEnMots, estArchive, estEtiquette, estEvenement, estMail, estModification, estReponse, estTiers, groupe, phrase, plage, valeurArgument, verbe } from "@/lib/clone-validation";
import type { Facteurs } from "@/lib/preuve";
import { TC } from "@/lib/textes-clone";
import { cadre, Confirmer, OCCUPE, PLEIN, poster, useRelecture } from "../gestes";
import { CarteBrouillon, PreparerBrouillons } from "./brouillons";

// La file « À valider » (lot C4.1, docs/clone-agent/05) : chaque carte dit l'action, ce qui l'a provoquée et l'aperçu exact
// de ce qui partira. Oui fait partir l'action ; le texte d'un mail se corrige sur place avant (modifier) ; Écarter l'écarte.
// Un genre d'action déjà sûr se valide en lot, jamais pendant qu'une de ses cartes est corrigée ou en route. Valider et
// Écarter s'appliquent au clic, comme dans la toile (règle de Julien du 26.11.2026 : le bouton poussé est la réponse) ; se
// confirment seulement un engagement (payer, signer, supprimer... : la règle garde la confirmation pour ce qui paie ou
// supprime) et l'annulation d'un envoi. Au plancher, la porte attend une preuve d'identité récente : la carte la demande (clé
// d'accès ou code), puis le geste repart seul, avec la session de la porte renouvelée (comme la toile). À la suite, les
// brouillons du premier service (Q12 de l'audit) : une panne de la porte les tait, la file reste.

export function EcranAValider({ initial, brouillons: brouillonsInitiaux = null, facteurs = { cle: false, code: false } }: { initial: Carte[]; brouillons?: Brouillon[] | null; facteurs?: Facteurs }) {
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
  // (sa réponse peut ouvrir une nouvelle fenêtre : l'annulation viserait l'envoi d'avant).
  const [enRoute, setEnRoute] = useState<Set<number>>(new Set());
  const relire = useRelecture<Carte[]>("/api/clone/a-valider", setListe);
  const relireBrouillons = useRelecture<Brouillon[]>("/api/clone/brouillons", setBrouillons);
  const corriger = useCallback((id: number, oui: boolean) => setCorrigees((s) => basculer(s, id, oui)), []);
  const occuper = useCallback((id: number, oui: boolean) => setEnRoute((s) => basculer(s, id, oui)), []);
  const mailEnRoute = liste.some((c) => enRoute.has(c.id) && estMail(c.apercu));
  // Les genres sûrs et connus qui ont au moins deux cartes : une seule se valide sur sa carte.
  const lots = new Map<string, Carte[]>();
  for (const c of liste) if (c.lot && TC.genresAction[groupe(c)]) lots.set(groupe(c), [...(lots.get(groupe(c)) ?? []), c]);
  const enLot = [...lots].filter(([, l]) => l.length > 1);
  const validerLot = async (g: string, l: Carte[]) => {
    if (lotEnRoute !== null || l.some((c) => enRoute.has(c.id))) return;
    setNote(null);
    setLotEnRoute(g);
    try {
      const [domaine, genre] = g.split(":");
      const ids = l.map((c) => c.id);
      const r = await poster("/api/clone/a-valider", { geste: "lot", domaine, genre, ids });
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
            className={`${PLEIN} ${OCCUPE}`}
            disabled={l.some((c) => corrigees.has(c.id))}
            aria-disabled={lotEnRoute !== null || l.some((c) => enRoute.has(c.id))}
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
      {liste.map((c) => (
        <CarteAValider
          key={c.id}
          carte={c}
          bloquee={lotEnRoute !== null && !!c.lot && groupe(c) === lotEnRoute}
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
      {brouillons?.map((b) => (
        <CarteBrouillon key={`${b.id}-${b.etat}`} brouillon={b} relire={relireBrouillons} />
      ))}
      {brouillons && <PreparerBrouillons relire={relireBrouillons} />}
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

/** Une ligne de l'aperçu : son nom, puis sa valeur. */
export function Ligne({ nom, children }: { nom: string; children: React.ReactNode }) {
  return (
    <div className="flex min-w-0 gap-3 text-[14.5px]">
      <span className="w-24 flex-none text-c-texte-3 @max-[700px]:w-20">{nom}</span>
      <span className="min-w-0 flex-1 break-words" suppressHydrationWarning>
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
  if (estTiers(a)) return Object.entries(a.arguments).map(([k, v]) => <Ligne key={k} nom={k}>{valeurArgument(v)}</Ligne>);
  return null;
}

function CarteAValider({
  carte: c,
  bloquee,
  occuper,
  facteurs,
  relire,
  signaler,
  corriger,
}: {
  carte: Carte;
  /** Son lot est en route : la carte attend, sans geste ni correction. */
  bloquee: boolean;
  occuper: (id: number, oui: boolean) => void;
  facteurs: Facteurs;
  relire: () => Promise<unknown>;
  signaler: (t: string | null, envoi?: { id: number; part: number }) => void;
  corriger: (id: number, oui: boolean) => void;
}) {
  const corps = estMail(c.apercu) ? c.apercu.corps : null;
  const [texte, setTexte] = useState(corps ?? "");
  // Le geste en route : les deux boutons attendent la réponse de la porte.
  const [occupe, setOccupe] = useState(false);
  const [souci, setSouci] = useState<string | null>(null);
  // Un engagement (payer, signer, supprimer...) se confirme : la règle garde la confirmation pour ce qui paie ou supprime.
  const [confirmer, setConfirmer] = useState(false);
  // Le plancher : la fenêtre de la preuve d'identité, ouverte sur le refus de la porte.
  const [preuve, setPreuve] = useState(false);
  const modifie = corps !== null && texte !== corps;
  const cause = causeEnMots(c.cause, c.apercu);
  const engagement = c.genre === "engager";
  const attend = occupe || bloquee;
  // apresPreuve : le geste repart seul après la preuve d'identité ; un second refus se dit, sans rouvrir la fenêtre.
  const agir = async (g: "oui" | "non", apresPreuve = false) => {
    if (attend) return;
    signaler(null);
    setSouci(null);
    setOccupe(true);
    occuper(c.id, true);
    try {
      const decision = g === "non" ? "non" : modifie ? "modifier" : "oui";
      const r = await poster("/api/clone/a-valider", { geste: decision, id: c.id, ...(decision === "modifier" ? { corps: texte } : {}) });
      if (!r.ok) {
        const erreur = typeof r.corps.erreur === "string" ? r.corps.erreur : TC.erreurGenerale;
        if (r.corps.preuve === true) {
          setSouci(erreur);
          if (!apresPreuve) setPreuve(true);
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
      occuper(c.id, false);
    }
  };
  return (
    <div className={cadre} data-testid={`carte-${c.id}`}>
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
          className="w-full resize-y rounded-[10px] border-0 bg-c-fond px-3.5 py-3 text-[15px] leading-6 text-c-texte outline-none focus-visible:shadow-[inset_0_0_0_1px_var(--c-texte-3)]"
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
          aria-disabled={attend}
          className={`${PLEIN} ${OCCUPE}`}
          disabled={corps !== null && !texte.trim()}
          onClick={() => (engagement ? !attend && setConfirmer(true) : void agir("oui"))}
        >
          {verbe(c.apercu)}
        </button>
      </div>
      <Confirmer question={TC.engagerConfirmer} action={verbe(c.apercu)} ouvert={confirmer} fermer={() => setConfirmer(false)} faire={() => agir("oui")} />
      <FenetrePreuve
        facteurs={facteurs}
        ouvert={preuve}
        fermer={() => setPreuve(false)}
        // La preuve faite, le geste repart seul : le bouton poussé était déjà la réponse (comme la toile).
        fait={() => void agir("oui", true)}
        secours={false}
        sansFacteur={
          <>
            {TS.sansFacteur}{" "}
            {/* La fenêtre se ferme en partant : les Réglages passent devant À valider, qui reste monté dessous. */}
            <Link href="/clone/reglages/compte" className="font-medium text-c-texte hover:underline" onClick={() => setPreuve(false)}>
              {TC.sectionsReglages.compte}
            </Link>
          </>
        }
      />
    </div>
  );
}
