"use client";

import { CopilotKitProvider, useAgent, useCopilotKit } from "@copilotkit/react-core/v2";
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { actives, elements } from "@/lib/accueil-fil";
import { T } from "@/lib/textes";
import { CarteAccueil, Notes, type EtatVu } from "./accueil-cartes";
import { Fleche } from "./icones";
import { Tete } from "./tete";

// L'accueil des entreprises (lot E2, docs/clone-agent/11-espace-client.md) : on raconte son entreprise, l'agent d'accueil
// note, propose un modèle, prend le prénom et prépare l'agent ; on l'essaie et on le met en service dans le même fil. Dans
// l'espace du client (lot E4.1), à droite de son menu ; enTete : l'agent en service et ses chiffres, au-dessus du fil.

type MessageAgui = { id: string; role: string; content?: unknown };
type Memoire = { threadId: string; messages: MessageAgui[] };

/** Le fil d'un client, gardé dans l'onglet : un rechargement retrouve la conversation (l'agent, lui, la garde chez lui). */
const cleFil = (client: string) => "megga-accueil-" + client;

function lireFil(client: string): Memoire | null {
  try {
    const v = JSON.parse(sessionStorage.getItem(cleFil(client)) ?? "null");
    return v && typeof v.threadId === "string" && Array.isArray(v.messages) ? v : null;
  } catch {
    return null;
  }
}

function garderFil(client: string, threadId: string, messages: MessageAgui[]) {
  try {
    sessionStorage.setItem(cleFil(client), JSON.stringify({ threadId, messages }));
  } catch {
    // un onglet sans stockage : le fil se perd au rechargement, rien d'autre
  }
}

export function Accueil({ client, entreprise, etatInitial, enTete = null }: {
  client: string;
  entreprise: string;
  etatInitial: EtatVu | null;
  enTete?: React.ReactNode;
}) {
  // Le fil gardé se lit une fois monté (le stockage de l'onglet n'existe pas au rendu du serveur).
  const [memoire, setMemoire] = useState<Memoire | null | undefined>(undefined);
  // eslint-disable-next-line react-hooks/set-state-in-effect -- lu une fois monté : au rendu du serveur, aucun stockage
  useEffect(() => setMemoire(lireFil(client)), [client]);
  if (memoire === undefined) return null;
  return (
    <CopilotKitProvider runtimeUrl={`/api/accueil/${encodeURIComponent(client)}/copilotkit`} showDevConsole={false} enableInspector={false}>
      <FilAccueil client={client} entreprise={entreprise} etatInitial={etatInitial} memoire={memoire} enTete={enTete} />
    </CopilotKitProvider>
  );
}

function FilAccueil({ client, entreprise, etatInitial, memoire, enTete }: {
  client: string;
  entreprise: string;
  etatInitial: EtatVu | null;
  memoire: Memoire | null;
  enTete: React.ReactNode;
}) {
  const { agent, isReady } = useAgent({ agentId: "accueil" });
  const { copilotkit } = useCopilotKit();
  const [texte, setTexte] = useState("");
  const [souci, setSouci] = useState(false);
  const [etat, setEtat] = useState<EtatVu | null>(etatInitial);
  const restaure = useRef(false);
  const fond = useRef<HTMLDivElement>(null);
  const zone = useRef<HTMLTextAreaElement>(null);

  // L'agent de CopilotKit reprend son fil par son identifiant : une écriture voulue sur l'objet que rend useAgent (comme fil.tsx).
  // eslint-disable-next-line react-hooks/immutability
  useEffect(() => {
    if (!isReady || restaure.current) return;
    restaure.current = true;
    if (memoire && !agent.messages.length) {
      // eslint-disable-next-line react-hooks/immutability
      agent.threadId = memoire.threadId;
      agent.setMessages(memoire.messages as never);
    }
  }, [isReady, agent, memoire]);

  const messages = agent.messages as MessageAgui[];
  useEffect(() => {
    if (restaure.current && messages.length) garderFil(client, agent.threadId, [...messages]);
  }, [client, agent.threadId, messages, messages.length, agent.isRunning]);

  const relire = useCallback(async () => {
    const r = await fetch(`/api/accueil/${encodeURIComponent(client)}`).catch(() => null);
    if (r?.ok) setEtat(await r.json());
  }, [client]);

  const els = elements(messages);
  const actif = actives(els, etat?.version ?? null);
  const enCours = agent.isRunning;
  const attend = enCours && els.at(-1)?.genre === "bulle" && (els.at(-1) as { role: string }).role === "user";
  const prenom = etat?.prenom ?? "";

  const dernier = els.at(-1)?.id;
  useLayoutEffect(() => {
    fond.current?.scrollIntoView({ block: "end" });
  }, [els.length, dernier, attend]);

  const envoi = useRef(false); // deux appuis avant le rendu suivant : un seul tour

  async function envoyer(t = texte.trim()) {
    if (!t || enCours || !isReady || envoi.current) return;
    envoi.current = true;
    try {
      await tour(t);
    } finally {
      envoi.current = false;
    }
  }

  async function tour(t: string) {
    setTexte("");
    if (zone.current) zone.current.style.height = "auto";
    setSouci(false);
    agent.addMessage({ id: crypto.randomUUID(), role: "user", content: t } as never);
    const avant = agent.messages.length;
    try {
      await copilotkit.runAgent({ agent });
    } catch {
      setSouci(true);
    }
    const reponses = (agent.messages as MessageAgui[]).slice(avant);
    if (!reponses.some((m) => m.role === "assistant" && typeof m.content === "string" && m.content.trim())) setSouci(true);
    void relire();
  }

  return (
    <div className="flex min-h-0 flex-1">
      <main className="flex min-w-0 flex-1 flex-col">
        {enTete && (
          <div className="flex-none px-6 pt-7 pb-1 max-[760px]:px-3.5 max-[760px]:pt-5">
            <div className="mx-auto max-w-[760px]">{enTete}</div>
          </div>
        )}
        <div className={"min-h-0 flex-1 overflow-y-auto px-6 pb-3 max-[760px]:px-3.5 " + (enTete ? "pt-5" : "pt-10 max-[760px]:pt-5")} data-testid="fil-accueil">
          <div className="mx-auto flex max-w-[760px] flex-col gap-[18px]">
            <Bulle texte={T.accueilBonjour(entreprise)} />
            {els.map((e) =>
              e.genre === "bulle" ? (
                e.role === "user" ? (
                  <div key={e.id} className="max-w-[75%] self-end rounded-[20px_20px_6px_20px] bg-hover px-4 py-2.5 whitespace-pre-wrap max-[760px]:max-w-[90%]">
                    {e.texte}
                  </div>
                ) : (
                  <Bulle key={e.id} texte={e.texte} />
                )
              ) : (
                <CarteAccueil
                  key={e.id}
                  carte={e.carte}
                  client={client}
                  prenom={prenom}
                  active={!enCours && actif.has(e.id)}
                  onDire={(t) => void envoyer(t)}
                />
              ),
            )}
            {attend && (
              <div className="flex items-start gap-3" aria-live="polite">
                <Tete couleur={0} yeux={0} className="w-11 flex-none pt-1" />
                <div className="points pt-4"><i /><i /><i /></div>
              </div>
            )}
            {souci && <div className="text-center text-[13px] text-muted-ink">{T.sansReponse}</div>}
            <div ref={fond} />
          </div>
        </div>
        <div className="flex-none px-6 pt-2 pb-[max(18px,env(safe-area-inset-bottom))] max-[760px]:px-3">
          <form
            className="trait relative mx-auto flex max-w-[760px] items-end gap-1.5 rounded-[30px] bg-bg py-[7px] pr-[7px] pl-[18px] shadow-doux"
            onSubmit={(e) => {
              e.preventDefault();
              void envoyer();
            }}
          >
            <textarea
              ref={zone}
              rows={1}
              value={texte}
              maxLength={4000}
              placeholder={T.racontez}
              aria-label={T.racontez}
              className="min-h-0 flex-1 resize-none self-center border-0 bg-transparent px-0.5 py-2 text-[16px] text-ink outline-none placeholder:text-faint focus-visible:outline-none"
              onChange={(e) => {
                setTexte(e.target.value);
                e.target.style.height = "auto";
                e.target.style.height = Math.min(e.target.scrollHeight, 200) + "px";
              }}
              onKeyDown={(e) => {
                if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
                  e.preventDefault();
                  void envoyer();
                }
              }}
            />
            <button type="submit" aria-label={T.envoyer} title={T.envoyer} disabled={!texte.trim() || enCours || !isReady}
              className="grid size-10 flex-none place-items-center rounded-full bg-marque text-on-marque transition-opacity disabled:bg-eteint-fond disabled:text-eteint-texte">
              <Fleche className="size-[18px]" />
            </button>
          </form>
        </div>
      </main>
      <div className="w-[320px] flex-none overflow-y-auto bg-side px-4 py-10 max-[1000px]:hidden">
        <Notes etat={etat} />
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
