"use client";

import { CopilotKitProvider, useAgent, useCopilotKit } from "@copilotkit/react-core/v2";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { Fleche } from "@/components/console/icones";
import { Tete } from "@/components/console/tete";
import { actives, type Carte, type Echange, elements, type EtatAccueil, type MessageAgui, type Portrait, versMessages } from "@/lib/clone-accueil";
import { TC } from "@/lib/textes-clone";
import { BrancherCompte, cadre, Confirmer, GesteMission, Jauge, lireJson, PLEIN, PortraitVue, poster } from "./gestes";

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
  // Un tour, du message envoyé au fil relu à la porte : pendant ce temps, on peut écrire la suite, mais rien ne part (Entrée
  // ne fait rien, et le bouton d'envoi est éteint).
  const [tour, setTour] = useState(false);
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
  const relireBientot = useRef<ReturnType<typeof setTimeout>>(undefined);
  useEffect(() => {
    const abonnement = agent.subscribe({
      onRunErrorEvent: ({ event }: { event: { code?: string } }) => {
        codeErreur.current = event.code ?? "erreur";
      },
      // Une relecture pour toutes les cartes d'un même instant : un tour qui en pose plusieurs n'en fait qu'une ou deux.
      onToolCallResultEvent: () => {
        clearTimeout(relireBientot.current);
        relireBientot.current = setTimeout(() => void relire(), 250);
      },
    } as never);
    return () => abonnement.unsubscribe();
  }, [agent, relire]);

  // Le fil, relu à la porte une fois l'agent prêt : la porte fait foi, rien n'est gardé dans le navigateur.
  const restaure = useRef(false);
  // L'agent jamais prêt (la porte injoignable au démarrage) : un souci au bout de 10 secondes, jamais un écran muet.
  useEffect(() => {
    if (isReady) return;
    const minuteur = setTimeout(() => setSouci(TC.erreurGenerale), 10_000);
    return () => clearTimeout(minuteur);
  }, [isReady]);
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
    if (!t || enCours || tour || !isReady || !charge || envoi.current) return;
    envoi.current = true;
    setTour(true);
    try {
      await faireTour(t);
    } finally {
      envoi.current = false;
      setTour(false);
    }
  }

  async function faireTour(t: string) {
    setTexte("");
    if (zone.current) zone.current.style.height = "auto";
    setSouci(null);
    setNote(null);
    agent.addMessage({ id: crypto.randomUUID(), role: "user", content: t } as never);
    const avant = agent.messages.length;
    codeErreur.current = null;
    // CopilotKit ne lève pas : une erreur arrive par l'abonnement (RUN_ERROR), ou par un tour sans rien de neuf.
    await copilotkit.runAgent({ agent }).catch(() => undefined);
    const rien = !(agent.messages as MessageAgui[]).slice(avant).some((m) => m.role === "assistant" || m.role === "tool");
    // Posé par l'abonnement pendant le tour.
    const code: string | null = (codeErreur.current as string | null) ?? (rien ? "erreur" : null);
    // La porte fait foi : le fil est relu quand elle n'a pas gardé le message tel qu'il est à l'écran (une erreur, ou un
    // message retiré parce qu'il contenait un secret). Sinon, rien ne bouge : les cartes arrivées restent où elles sont.
    const derniers = await lireJson<{ echanges: Echange[] }>("/api/clone/conversation");
    const garde = derniers?.echanges.filter((x) => x.canal === "accueil" && x.auteur === "titulaire").at(-1)?.texte;
    // Le fil pas relu : on le dit, plutôt que de laisser à l'écran un message que la porte a peut-être remplacé.
    if ((code || garde !== t) && !(await resynchroniser())) setSouci(TC.erreurGenerale);
    if (code) {
      if (code === "trop_vite") setSouci(TC.erreurTropVite);
      else if (code !== "termine") setSouci(TC.erreurGenerale);
      // Le texte revient au champ, sans écraser ce qui a été tapé depuis, et seulement si la porte ne l'a pas gardé : renvoyé,
      // il serait deux fois dans le fil.
      if (code !== "termine" && garde !== t) setTexte((avant) => avant || t);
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
          <button type="submit" aria-label={TC.envoyer} title={TC.envoyer} disabled={!texte.trim() || enCours || tour || !isReady || !charge}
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

function CarteAccueilClone({ carte, etat, portrait, occupe, relire }: {
  carte: Carte;
  etat: EtatAccueil;
  portrait: Portrait | null;
  occupe: boolean;
  relire: () => Promise<unknown>;
}) {
  if (carte.genre === "compte") {
    const nom = TC.services[carte.service] ?? carte.service;
    const branche = etat.comptes.find((c) => c.service === carte.service && c.etat === "branche");
    const aRebrancher = etat.comptes.some((c) => c.service === carte.service && c.etat === "a_rebrancher");
    return (
      <div className={cadre(true)} data-testid={`carte-compte-${carte.service}`}>
        {branche ? (
          <>
            <div className="flex flex-col gap-0.5">
              <b>{TC.branche(nom)}</b>
              {branche.compte && <span className="text-[14px] text-muted-ink">{branche.compte}</span>}
            </div>
            {/* Le premier service (lot C3.4) : dès Gmail branché, trois réponses préparées sur sa vraie boîte. */}
            {(carte.service === "gmail" || carte.service === "outlook") && <PremierService />}
          </>
        ) : (
          <BrancherCompte service={carte.service} occupe={occupe} {...(aRebrancher ? { libelle: TC.rebrancher(nom) } : {})} />
        )}
      </div>
    );
  }
  if (carte.genre === "mission") {
    const m = portrait?.missions.find((x) => x.id === carte.id);
    if (!m) return null;
    return (
      <div className={cadre(true)} data-testid={`carte-mission-${carte.id}`}>
        <span>{m.description}</span>
        <GesteMission mission={m} relire={relire} />
      </div>
    );
  }
  // La jauge part du réglage enregistré, et de la suggestion de l'agent seulement s'il n'y en a pas : jamais l'écran ne
  // montre autre chose que ce qui est réglé, même après une réouverture.
  if (carte.genre === "autonomie")
    return <Jauge domaine={carte.domaine} depart={etat.autonomie[carte.domaine] ?? carte.suggestion} etat={etat} relire={relire} dansLeFil />;
  return <PortraitVue portrait={portrait} relire={relire} />;
}

/** Le premier service, dans le fil de l'accueil : préparer trois réponses, puis les voir sur l'écran des brouillons. */
function PremierService() {
  const router = useRouter();
  const [ouvert, setOuvert] = useState(false);
  const [occupe, setOccupe] = useState(false);
  const [note, setNote] = useState<string | null>(null);
  return (
    <div className="flex flex-wrap items-center gap-3" data-testid="premier-service">
      <span className="min-w-0 flex-1">{TC.premierService}</span>
      <button type="button" className={PLEIN} disabled={occupe} onClick={() => setOuvert(true)}>{occupe ? TC.preparation : TC.preparer}</button>
      {note && <span role="status" className="w-full text-[14px] text-muted-ink">{note}</span>}
      <Confirmer
        question={TC.preparerConfirmer}
        action={TC.preparer}
        ouvert={ouvert}
        fermer={() => setOuvert(false)}
        faire={async () => {
          // La fenêtre se ferme tout de suite : l'attente se voit sur le bouton.
          setNote(null);
          setOccupe(true);
          void (async () => {
            try {
              const r = await poster("/api/clone/brouillons", { geste: "preparer" });
              if (r.ok && Number(r.corps.prepares) > 0) router.push("/clone/brouillons");
              else setNote(r.ok && r.corps.raison === "aucun" ? TC.aucunBrouillon : r.ok && r.corps.raison === "compte" ? TC.brancherDabord(TC.services.gmail) : TC.erreurGenerale);
            } finally {
              setOccupe(false);
            }
          })();
        }}
      />
    </div>
  );
}
