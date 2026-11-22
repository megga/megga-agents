"use client";

import { CopilotKitProvider, useAgent, useCopilotKit } from "@copilotkit/react-core/v2";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { Fleche } from "@/components/console/icones";
import { Tete } from "@/components/console/tete";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogTitle } from "@/components/ui/dialog";
import { actives, type Carte, type Echange, elements, type EtatAccueil, type MessageAgui, NIVEAUX, type Niveau, type Portrait, versMessages } from "@/lib/clone-accueil";
import { TC } from "@/lib/textes-clone";

// L'accueil du clone (lot C2.3, docs/clone-agent/03) : on raconte, l'agent d'accueil note et fait apparaître ses cartes dans
// le fil (une mission tirée d'une corvée, le bouton pour brancher un compte, le portrait, le curseur d'autonomie). Le fil se
// relit à la porte à chaque ouverture : on reprend là où on s'était arrêté. Chaque geste passe par une confirmation.

type Retour = "branche" | "refuse" | "erreur" | null;

export function AccueilClone({ etatInitial, retour }: { etatInitial: EtatAccueil; retour: Retour }) {
  return (
    <CopilotKitProvider runtimeUrl="/api/clone/copilotkit" showDevConsole={false} enableInspector={false}>
      <FilAccueil etatInitial={etatInitial} retour={retour} />
    </CopilotKitProvider>
  );
}

async function lireJson<T>(chemin: string): Promise<T | null> {
  const r = await fetch(chemin, { cache: "no-store" }).catch(() => null);
  return r?.ok ? ((await r.json()) as T) : null;
}

async function poster(chemin: string, corps: unknown): Promise<{ ok: boolean; corps: Record<string, unknown> }> {
  const r = await fetch(chemin, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(corps) }).catch(() => null);
  return { ok: !!r?.ok, corps: ((await r?.json().catch(() => null)) ?? {}) as Record<string, unknown> };
}

function FilAccueil({ etatInitial, retour }: { etatInitial: EtatAccueil; retour: Retour }) {
  const { agent, isReady } = useAgent({ agentId: "accueil" });
  const { copilotkit } = useCopilotKit();
  const router = useRouter();
  const [texte, setTexte] = useState("");
  const [souci, setSouci] = useState<string | null>(retour === "erreur" ? TC.erreurGenerale : null);
  // Un compte branché se voit sur sa carte ; seul un refus se dit à part.
  const [note, setNote] = useState<string | null>(retour === "refuse" ? TC.compteRefuse : null);
  const [etat, setEtat] = useState<EtatAccueil>(etatInitial);
  const [portrait, setPortrait] = useState<Portrait | null>(null);
  const [charge, setCharge] = useState(false);
  const fond = useRef<HTMLDivElement>(null);
  const zone = useRef<HTMLTextAreaElement>(null);
  const envoi = useRef(false);

  const relire = useCallback(async () => {
    const [e, p] = await Promise.all([lireJson<EtatAccueil>("/api/clone/accueil"), lireJson<Portrait>("/api/clone/portrait")]);
    if (e) setEtat(e);
    if (p) setPortrait(p);
    return e;
  }, []);

  /** Le fil de l'accueil relu à la porte, qui fait foi : jusqu'à 4 pages de 50 (un accueil a 80 tours au plus). */
  const resynchroniser = useCallback(async (): Promise<boolean> => {
    let tout: Echange[] = [];
    let avant: number | undefined;
    for (let page = 0; page < 4; page++) {
      const c = await lireJson<{ echanges: Echange[] }>(`/api/clone/conversation${avant ? `?avant=${avant}` : ""}`);
      if (!c) return false;
      tout = [...c.echanges, ...tout];
      if (c.echanges.length < 50 || !c.echanges.some((e) => e.canal === "accueil")) break;
      avant = c.echanges[0].id;
    }
    agent.setMessages(versMessages(tout.filter((e) => e.canal === "accueil")) as never);
    return true;
  }, [agent]);

  // Une erreur du tour (la porte la dit par un code stable), et chaque carte dès qu'elle arrive : le portrait est relu
  // pour qu'une mission proposée s'affiche aussitôt.
  const codeErreur = useRef<string | null>(null);
  useEffect(() => {
    const abonnement = agent.subscribe({
      onRunErrorEvent: ({ event }: { event: { code?: string } }) => {
        codeErreur.current = event.code ?? "erreur";
      },
      onToolCallResultEvent: () => {
        void relire();
      },
    } as never);
    return () => abonnement.unsubscribe();
  }, [agent, relire]);

  // Le fil, relu à la porte une fois l'agent prêt : la porte fait foi, rien n'est gardé dans le navigateur.
  const restaure = useRef(false);
  // eslint-disable-next-line react-hooks/immutability -- l'agent reprend le fil de la porte (plus bas)
  useEffect(() => {
    if (!isReady || restaure.current) return;
    restaure.current = true;
    void (async () => {
      // Un fil par ouverture : la console n'en garde aucun, la porte sait seule de qui il s'agit.
      // eslint-disable-next-line react-hooks/immutability -- une écriture voulue sur l'objet que rend useAgent
      agent.threadId = `accueil-${crypto.randomUUID()}`;
      if (!(await resynchroniser())) setSouci(TC.erreurGenerale);
      await relire();
      setCharge(true);
    })();
    if (retour) router.replace("/clone");
    if (window.matchMedia?.("(pointer: fine)").matches) zone.current?.focus();
  }, [isReady, agent, relire, resynchroniser, retour, router]);

  const messages = agent.messages as MessageAgui[];
  const els = elements(messages);
  const actif = actives(els);
  const enCours = agent.isRunning;
  const attend = enCours && els.at(-1)?.genre === "bulle" && (els.at(-1) as { role: string }).role === "user";

  const dernier = els.at(-1)?.id;
  useLayoutEffect(() => {
    fond.current?.scrollIntoView({ block: "end" });
  }, [els.length, dernier, attend]);

  async function envoyer() {
    const t = texte.trim();
    if (!t || enCours || !isReady || !charge || envoi.current) return;
    envoi.current = true;
    setTexte("");
    if (zone.current) zone.current.style.height = "auto";
    setSouci(null);
    setNote(null);
    agent.addMessage({ id: crypto.randomUUID(), role: "user", content: t } as never);
    const avant = agent.messages.length;
    codeErreur.current = null;
    // CopilotKit ne lève pas : une erreur arrive par l'abonnement (RUN_ERROR), ou par un tour sans rien de neuf.
    await copilotkit.runAgent({ agent }).catch(() => undefined);
    envoi.current = false;
    const rien = !(agent.messages as MessageAgui[]).slice(avant).some((m) => m.role === "assistant" || m.role === "tool");
    // Posé par l'abonnement pendant le tour.
    const code: string | null = (codeErreur.current as string | null) ?? (rien ? "erreur" : null);
    if (code) {
      // La porte fait foi : le fil est relu, un message qu'elle n'a pas gardé disparaît, et le texte revient au champ.
      await resynchroniser();
      if (code === "trop_vite") setSouci(TC.erreurTropVite);
      else if (code !== "termine") setSouci(TC.erreurGenerale);
      if (code !== "termine") setTexte(t);
    }
    const e = await relire();
    // L'accueil terminé : l'espace passe à la conversation avec le clone, dans le même fil.
    if (e?.termine) router.refresh();
  }

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="min-h-0 flex-1 overflow-y-auto px-6 pt-8 pb-3 max-[760px]:px-3.5 max-[760px]:pt-5" data-testid="fil-accueil-clone">
        <div className="mx-auto flex max-w-[760px] flex-col gap-[18px]">
          {els.map((e) =>
            e.genre === "bulle" ? (
              e.role === "user" ? (
                <div key={e.id} className="max-w-[75%] self-end rounded-[20px_20px_6px_20px] bg-hover px-4 py-2.5 whitespace-pre-wrap max-[760px]:max-w-[90%]">
                  {e.texte}
                </div>
              ) : (
                <Bulle key={e.id} texte={e.texte} />
              )
            ) : actif.has(e.id) ? (
              <CarteAccueilClone key={e.id} carte={e.carte} etat={etat} portrait={portrait} occupe={enCours} relire={relire} />
            ) : null,
          )}
          {attend && (
            <div className="flex items-start gap-3" aria-live="polite">
              <Tete couleur={0} yeux={0} className="w-11 flex-none pt-1" />
              <div className="points pt-4"><i /><i /><i /></div>
            </div>
          )}
          {note && <div className="text-center text-[13px] font-semibold text-muted-ink">{note}</div>}
          {souci && <div role="alert" className="text-center text-[13px] text-muted-ink">{souci}</div>}
          <div ref={fond} />
        </div>
      </div>
      <div className="flex-none px-6 pt-2 pb-[max(18px,env(safe-area-inset-bottom))] max-[760px]:px-3">
        <form
          className="trait relative mx-auto flex max-w-[760px] items-end gap-1.5 rounded-[30px] bg-bg py-[7px] pr-[7px] pl-[18px] shadow-doux"
          onSubmit={(ev) => {
            ev.preventDefault();
            void envoyer();
          }}
        >
          <textarea
            ref={zone}
            rows={1}
            value={texte}
            maxLength={4000}
            placeholder={TC.ecrire}
            aria-label={TC.ecrire}
            className="min-h-0 flex-1 resize-none self-center border-0 bg-transparent px-0.5 py-2 text-[16px] text-ink outline-none placeholder:text-faint focus-visible:outline-none"
            onChange={(ev) => {
              setTexte(ev.target.value);
              ev.target.style.height = "auto";
              ev.target.style.height = Math.min(ev.target.scrollHeight, 200) + "px";
            }}
            onKeyDown={(ev) => {
              if (ev.key === "Enter" && !ev.shiftKey && !ev.nativeEvent.isComposing) {
                ev.preventDefault();
                void envoyer();
              }
            }}
          />
          <button type="submit" aria-label={TC.envoyer} title={TC.envoyer} disabled={!texte.trim() || enCours || !isReady || !charge}
            className="grid size-10 flex-none place-items-center rounded-full bg-marque text-on-marque transition-opacity disabled:opacity-40">
            <Fleche className="size-[18px]" />
          </button>
        </form>
      </div>
    </div>
  );
}

function Bulle({ texte }: { texte: string }) {
  return (
    <div className="flex items-start gap-3">
      <Tete couleur={0} yeux={0} className="w-11 flex-none pt-1" />
      <div className="min-w-0 flex-1 pt-2 whitespace-pre-wrap">{texte}</div>
    </div>
  );
}

/** Une confirmation avant chaque geste (règle de Julien) : la question, Annuler, et le geste. */
function Confirmer({ question, action, ouvert, fermer, faire }: { question: string; action: string; ouvert: boolean; fermer: () => void; faire: () => Promise<void> }) {
  const [occupe, setOccupe] = useState(false);
  return (
    <Dialog open={ouvert} onOpenChange={(o) => !o && !occupe && fermer()}>
      <DialogContent className="max-w-[360px] rounded-[24px]">
        <DialogTitle className="pr-6 text-[17px] font-bold">{question}</DialogTitle>
        <div className="mt-2 flex gap-2">
          <Button type="button" variant="outline" className="h-10 flex-1 rounded-full" disabled={occupe} onClick={fermer}>{TC.annuler}</Button>
          <Button
            type="button"
            className="h-10 flex-1 rounded-full font-bold"
            disabled={occupe}
            onClick={async () => {
              setOccupe(true);
              try {
                await faire();
              } finally {
                setOccupe(false);
                fermer();
              }
            }}
          >
            {action}
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}

const CADRE = "trait flex flex-col gap-3 rounded-[22px] bg-bg p-4 max-[760px]:p-3 ml-14 max-[760px]:ml-0";
const PLEIN = "h-10 rounded-full bg-marque px-5 text-[14.5px] font-bold text-on-marque disabled:opacity-40";
const CONTOUR = "trait h-10 rounded-full bg-bg px-5 text-[14.5px] font-semibold disabled:opacity-40";

function CarteAccueilClone({ carte, etat, portrait, occupe, relire }: {
  carte: Carte;
  etat: EtatAccueil;
  portrait: Portrait | null;
  occupe: boolean;
  relire: () => Promise<unknown>;
}) {
  if (carte.genre === "compte") return <CarteCompte service={carte.service} etat={etat} occupe={occupe} />;
  if (carte.genre === "mission") return <CarteMission id={carte.id} portrait={portrait} relire={relire} />;
  // La clé suit le réglage enregistré : une fois enregistré (ou changé ailleurs), la jauge repart de lui.
  if (carte.genre === "autonomie")
    return <CarteAutonomie key={String(etat.autonomie[carte.domaine])} domaine={carte.domaine} suggestion={carte.suggestion} etat={etat} relire={relire} />;
  return <CartePortrait portrait={portrait} relire={relire} />;
}

function CarteCompte({ service, etat, occupe }: { service: string; etat: EtatAccueil; occupe: boolean }) {
  const [ouvert, setOuvert] = useState(false);
  const [souci, setSouci] = useState<string | null>(null);
  const nom = TC.services[service] ?? service;
  const branche = etat.comptes.find((c) => c.service === service && c.etat === "branche");
  return (
    <div className={CADRE} data-testid={`carte-compte-${service}`}>
      {branche ? (
        <div className="flex flex-col gap-0.5">
          <b>{TC.branche(nom)}</b>
          {branche.compte && <span className="text-[14px] text-muted-ink">{branche.compte}</span>}
        </div>
      ) : (
        <div className="flex flex-wrap items-center gap-3">
          <button type="button" className={PLEIN} disabled={occupe} onClick={() => setOuvert(true)}>{TC.brancher(nom)}</button>
          {souci && <span className="text-[14px] text-muted-ink">{souci}</span>}
        </div>
      )}
      <Confirmer
        question={TC.brancherConfirmer(nom)}
        action={TC.brancher(nom)}
        ouvert={ouvert}
        fermer={() => setOuvert(false)}
        faire={async () => {
          setSouci(null);
          const r = await poster("/api/clone/comptes/lien", { service });
          if (r.ok && typeof r.corps.url === "string") window.location.assign(r.corps.url);
          else setSouci(typeof r.corps.erreur === "string" ? r.corps.erreur : TC.erreurGenerale);
        }}
      />
    </div>
  );
}

function CarteMission({ id, portrait, relire }: { id: number; portrait: Portrait | null; relire: () => Promise<unknown> }) {
  const [geste, setGeste] = useState<"acceptee" | "refusee" | null>(null);
  const [souci, setSouci] = useState<string | null>(null);
  const m = portrait?.missions.find((x) => x.id === id);
  if (!m) return null;
  return (
    <div className={CADRE} data-testid={`carte-mission-${id}`}>
      <span>{m.description}</span>
      {m.etat === "acceptee" ? (
        <b className="text-[14px]">{TC.acceptee}</b>
      ) : m.etat === "refusee" ? (
        <span className="text-[14px] text-muted-ink">{TC.refusee}</span>
      ) : (
        <div className="flex flex-wrap items-center gap-2">
          <button type="button" className={PLEIN} onClick={() => setGeste("acceptee")}>{TC.accepter}</button>
          <button type="button" className={CONTOUR} onClick={() => setGeste("refusee")}>{TC.refuser}</button>
          {souci && <span className="text-[14px] text-muted-ink">{souci}</span>}
        </div>
      )}
      <Confirmer
        question={geste === "refusee" ? TC.refuserConfirmer : TC.accepterConfirmer}
        action={geste === "refusee" ? TC.refuser : TC.accepter}
        ouvert={geste !== null}
        fermer={() => setGeste(null)}
        faire={async () => {
          setSouci(null);
          const r = await poster("/api/clone/portrait", { genre: "mission", id, valeur: geste });
          if (!r.ok) setSouci(TC.erreurGenerale);
          await relire();
        }}
      />
    </div>
  );
}

type Ligne = { genre: "fait" | "personne" | "regle" | "mission"; id: number; texte: string; aConfirmer: boolean };

function lignes(p: Portrait): { titre: string; l: Ligne[] }[] {
  return [
    { titre: TC.sections.faits, l: p.faits.map((f) => ({ genre: "fait" as const, id: f.id, texte: `${f.attribut} : ${f.valeur}`, aConfirmer: !f.confirme })) },
    { titre: TC.sections.personnes, l: p.personnes.map((x) => ({ genre: "personne" as const, id: x.id, texte: x.lien ? `${x.nom}, ${x.lien}` : x.nom, aConfirmer: !x.confirme })) },
    { titre: TC.sections.regles, l: p.regles.filter((r) => r.active).map((r) => ({ genre: "regle" as const, id: r.id, texte: r.texte, aConfirmer: false })) },
    // Une mission encore proposée a sa carte dans le fil : le portrait ne montre que celles acceptées.
    { titre: TC.sections.missions, l: p.missions.filter((x) => x.etat === "acceptee").map((x) => ({ genre: "mission" as const, id: x.id, texte: x.description, aConfirmer: false })) },
  ].filter((s) => s.l.length);
}

function CartePortrait({ portrait, relire }: { portrait: Portrait | null; relire: () => Promise<unknown> }) {
  const [retirer, setRetirer] = useState<Ligne | null>(null);
  const [souci, setSouci] = useState<string | null>(null);
  if (!portrait) return null;
  const sections = lignes(portrait);
  return (
    <div className={CADRE} data-testid="carte-portrait">
      <b>{TC.portraitTitre}</b>
      {sections.map((s) => (
        <div key={s.titre} className="flex flex-col gap-1">
          <span className="text-[13px] font-semibold text-muted-ink">{s.titre}</span>
          {s.l.map((l) => (
            <div key={`${l.genre}-${l.id}`} className="group flex items-start gap-2 rounded-xl px-2 py-1 hover:bg-hover">
              <span className="min-w-0 flex-1">{l.texte}</span>
              {l.aConfirmer && <span className="flex-none text-[12.5px] text-muted-ink">{TC.aConfirmer}</span>}
              <button
                type="button"
                className="flex-none text-[13px] font-semibold text-muted-ink opacity-0 transition-opacity group-hover:opacity-100 focus-visible:opacity-100 max-[760px]:opacity-100"
                onClick={() => setRetirer(l)}
              >
                {TC.retirer}
              </button>
            </div>
          ))}
        </div>
      ))}
      {souci && <span className="text-[14px] text-muted-ink">{souci}</span>}
      <Confirmer
        question={TC.retirerConfirmer}
        action={TC.retirer}
        ouvert={retirer !== null}
        fermer={() => setRetirer(null)}
        faire={async () => {
          setSouci(null);
          if (retirer && !(await poster("/api/clone/portrait", { genre: retirer.genre, id: retirer.id, supprimer: true })).ok) setSouci(TC.erreurGenerale);
          await relire();
        }}
      />
    </div>
  );
}

/**
 * Le curseur d'un domaine : une jauge à trois positions, sans rond, qui glisse. Elle part de la suggestion de l'agent ;
 * rien ne change avant « Enregistrer » et sa confirmation.
 */
function CarteAutonomie({ domaine, suggestion, etat, relire }: { domaine: string; suggestion: Niveau; etat: EtatAccueil; relire: () => Promise<unknown> }) {
  const enregistre = etat.autonomie[domaine] ?? null;
  const [choix, setChoix] = useState<Niveau | null>(suggestion);
  const [ouvert, setOuvert] = useState(false);
  const [souci, setSouci] = useState<string | null>(null);
  const i = choix ? NIVEAUX.indexOf(choix) : -1;
  const nomDomaine = TC.domaines[domaine] ?? domaine;
  return (
    <div className={CADRE} data-testid={`carte-autonomie-${domaine}`}>
      <b>{nomDomaine}</b>
      <div role="radiogroup" aria-label={nomDomaine} className="relative grid grid-cols-3 rounded-full bg-side p-1">
        {i >= 0 && (
          <span
            aria-hidden
            className="absolute top-1 bottom-1 left-1 rounded-full bg-marque transition-transform duration-300 ease-[cubic-bezier(0.22,1,0.36,1)]"
            style={{ width: "calc((100% - 0.5rem) / 3)", transform: `translateX(${i * 100}%)` }}
          />
        )}
        {NIVEAUX.map((n) => (
          <button
            key={n}
            type="button"
            role="radio"
            aria-checked={choix === n}
            className={"relative z-10 h-10 rounded-full px-2 text-[13.5px] font-semibold transition-colors duration-300 " + (choix === n ? "text-on-marque" : "text-ink")}
            onClick={() => setChoix(n)}
          >
            {TC.niveaux[n]}
          </button>
        ))}
      </div>
      {choix && choix !== enregistre && (
        <div className="flex flex-wrap items-center gap-3">
          <button type="button" className={PLEIN} onClick={() => setOuvert(true)}>{TC.enregistrer}</button>
          {souci && <span className="text-[14px] text-muted-ink">{souci}</span>}
        </div>
      )}
      <Confirmer
        question={TC.autonomieConfirmer(nomDomaine, choix ? TC.niveaux[choix] : "")}
        action={TC.enregistrer}
        ouvert={ouvert}
        fermer={() => setOuvert(false)}
        faire={async () => {
          setSouci(null);
          const r = await poster("/api/clone/autonomie", { domaine, niveau: choix });
          if (!r.ok) setSouci(TC.erreurGenerale);
          await relire();
        }}
      />
    </div>
  );
}
