"use client";

import { useRouter } from "next/navigation";
import { Fragment, useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { enteteCompte } from "@/components/clone/compte-onglet";
import { garderSaisie, Panne, SAISIE_GARDEE, saisieDe } from "@/components/clone/etats";
import { COLONNE, CloneEcrit, FIL, MessageClone, MessageMoi, Saisie } from "@/components/clone/fil";
import { VisageClone } from "@/components/clone/mascotte";
import { signalerReponse } from "@/lib/clone-onglet";
import { type CarteConnexion, cartesConnexion, type ServeurOutils } from "@/lib/clone-outils";
import { TC } from "@/lib/textes-clone";
import { CarteApp } from "./connexion";
import { lireJson } from "./gestes";

// La conversation avec son clone (lot C1.5b) : lue à la porte par /api/clone/conversation, chaque message remis par
// /api/clone/messages ; la réponse arrive d'un bloc, quand elle est prête (choix de Julien du 22.11.2026). Après un échec,
// la conversation est relue à la porte, qui fait foi : un message déjà traité n'est jamais à renvoyer. Une réponse peut porter
// des cartes : une application à connecter (connexion.tsx), avec son état relu dans la liste des outils.

/** Le message refusé revient au champ, avant ce qui a été tapé depuis : rien ne se perd, rien ne s'écrase. */
const rendu = (avant: string, t: string) => (avant.trim() && avant.trim() !== t ? `${t}\n\n${avant}` : t);

type Echange = { id: number | string; auteur: "titulaire" | "clone"; texte: string; cartes?: CarteConnexion[] };

/**
 * Une page de la conversation : les échanges à montrer, et, d'après la page brute, s'il y en a de plus anciens et d'où
 * remonter. Une réponse de l'accueil faite seulement de cartes (lot C2.3) n'a pas de texte : rien à montrer ici, mais elle
 * compte pour la page (sinon « plus anciens » disparaîtrait, ou la remontée tournerait sur place).
 */
async function lire(avant?: number | string): Promise<{ l: Echange[]; plein: boolean; premier: number | string | null } | null> {
  const r = await fetch(`/api/clone/conversation${avant ? `?avant=${avant}` : ""}`, { cache: "no-store", headers: enteteCompte() }).catch(() => null);
  if (!r?.ok) return null;
  const brut = ((await r.json().catch(() => null)) as { echanges: (Echange & { cartes?: unknown })[] } | null)?.echanges;
  if (!brut) return null;
  // Seules les cartes d'une réponse du clone qui proposent une application ; une réponse faite seulement d'elles se montre.
  const l = brut.map((e): Echange => ({ id: e.id, auteur: e.auteur, texte: e.texte, ...(e.auteur === "clone" ? { cartes: cartesConnexion(e.cartes) } : {}) }));
  return { l: l.filter((e) => e.texte.trim() || e.cartes?.length), plein: brut.length >= 50, premier: brut[0]?.id ?? null };
}

/** L'état de chaque application, relu dans la liste des outils : une carte sans état propose de la connecter. */
async function lireEtats(): Promise<Map<string, string> | null> {
  const l = await lireJson<ServeurOutils[]>("/api/clone/outils/liste");
  return l ? new Map(l.map((s) => [s.id, s.etat])) : null;
}

/**
 * retour : le retour de l'écran de connexion d'une application, partie de sa carte dans la conversation ; service : cette
 * carte, où le retour s'affiche (sinon, sous la conversation) ; utilisateur : le compte de la page, à qui le message gardé
 * appartient. cloneAttend : le clone attend (lot 3 de l'audit, 3.5) ; il ne lit plus et n'agit plus, la saisie se retire
 * (l'avis de l'argent, au-dessus, dit pourquoi).
 */
export function Conversation({ retour = null, service = null, utilisateur, cloneAttend = false }: { retour?: "branche" | "refuse" | "erreur" | null; service?: string | null; utilisateur: string; cloneAttend?: boolean }) {
  const router = useRouter();
  const [echanges, setEchanges] = useState<Echange[]>([]);
  const [etats, setEtats] = useState<Map<string, string>>(new Map());
  const [plusAnciens, setPlusAnciens] = useState(false);
  const [charge, setCharge] = useState(false);
  const [texte, setTexte] = useState("");
  const [attend, setAttend] = useState(false);
  const [synchro, setSynchro] = useState(false);
  // Connectée, la carte le dit ; un souci s'écrit sur sa carte, ou ici quand on ne sait pas laquelle.
  const [erreur, setErreur] = useState<string | null>(service ? null : retour === "refuse" ? TC.outilRefuse : retour === "erreur" ? TC.erreurGenerale : null);
  // Le retour sur sa carte, le temps de la session de l'écran (l'adresse redevient celle de la conversation).
  const [retourCarte] = useState(service && (retour === "refuse" || retour === "erreur") ? { service, retour } : null);
  const [annonce, setAnnonce] = useState("");
  // La conversation illisible au chargement (la porte n'a pas répondu) ; et les messages partis hors ligne, jamais arrivés.
  const [illisible, setIllisible] = useState(false);
  const [nonEnvoyes, setNonEnvoyes] = useState<ReadonlySet<string>>(new Set());
  const fond = useRef<HTMLDivElement>(null);
  const zone = useRef<HTMLTextAreaElement>(null);
  const defile = useRef<HTMLDivElement>(null);
  // Une remontée en cours ; et, après elle, la hauteur d'avant, pour garder sous les yeux le message qu'on lisait.
  const remonte = useRef(false);
  const hauteurAvant = useRef<number | null>(null);
  const incertain = useRef(false);
  const envois = useRef(0);
  const enAttente = useRef(new Map<string, { t: string; connu: number }>());
  const plusAncien = useRef<number | string | null>(null);

  const relireEtats = useCallback(async () => {
    const e = await lireEtats();
    if (e) setEtats(e);
  }, []);

  useEffect(() => {
    // Le retour de l'écran de connexion lu une fois : l'adresse redevient celle de la conversation.
    // L'adresse nettoyée sans naviguer, comme dans Applications : l'écran monté reste le seul.
    if (retour) window.history.replaceState(null, "", "/clone");
  }, [retour]);

  const charger = useCallback(() => {
    void lireEtats().then((e) => e && setEtats(e));
    void lire().then((page) => {
      // Un message déjà envoyé pendant le chargement (identifiant local) reste à la suite de l'historique.
      if (page) {
        plusAncien.current = page.premier;
        setEchanges((e) => [...page.l, ...e.filter((x) => typeof x.id === "string")]);
        setPlusAnciens(page.plein);
      }
      setIllisible(!page);
      setCharge(true);
      // Le message en cours avant une session expirée ou un rechargement revient au champ. La clé reste : l'effet qui suit la
      // réécrit dès que la conversation est chargée (un retour sur la conversation la relit sans la perdre).
      const garde = saisieDe(utilisateur);
      if (garde) setTexte((t) => t || garde);
    });
  }, [utilisateur]);

  useEffect(() => {
    charger();
    if (window.matchMedia?.("(pointer: fine)").matches) zone.current?.focus();
  }, [charger]);

  // Le message en cours se garde dans l'onglet à mesure qu'il s'écrit : une session expirée (vue par n'importe quel appel)
  // ou un rechargement ne le perd pas.
  useEffect(() => {
    if (!charge) return;
    try {
      if (texte) garderSaisie(utilisateur, texte);
      // Seulement le sien : celui d'un autre compte reste, le temps qu'il revienne.
      else if (saisieDe(utilisateur) !== null) sessionStorage.removeItem(SAISIE_GARDEE);
    } catch {
      // le stockage refusé : le texte reste au moins dans le champ
    }
  }, [texte, charge, utilisateur]);

  useLayoutEffect(() => {
    const d = defile.current;
    if (hauteurAvant.current !== null && d) {
      d.scrollTop += d.scrollHeight - hauteurAvant.current;
      hauteurAvant.current = null;
      return;
    }
    fond.current?.scrollIntoView({ block: "end" });
  }, [echanges.length, attend]);

  const remonter = useCallback(async () => {
    // D'où remonter : le plus ancien échange lu à la porte, même s'il n'est pas montré.
    const depuis = plusAncien.current ?? echanges[0]?.id;
    if (!depuis || remonte.current) return;
    remonte.current = true;
    const page = await lire(depuis);
    remonte.current = false;
    // L'erreur d'un message en attente de réponse reste ; une autre s'efface après une remontée réussie.
    if (!page) return setErreur((e) => e ?? TC.erreurGenerale);
    setErreur((e) => (e === TC.sansReponse ? e : null));
    setPlusAnciens(page.plein);
    if (page.premier !== null) plusAncien.current = page.premier;
    const l = page.l;
    if (!l.length) return;
    hauteurAvant.current = defile.current?.scrollHeight ?? null;
    setEchanges((e) => [...l, ...e]);
  }, [echanges]);

  /**
   * La conversation relue à la porte, qui fait foi, et fusionnée à ce qui est à l'écran : les messages d'après le plus
   * grand identifiant connu à l'envoi. Si la demande envoyée y est (reconnue à son texte), ils remplacent les bulles locales
   * (rien de l'historique remonté ne se perd) ; sinon, la bulle reste. Vrai si une réponse du clone la suit.
   */
  async function fusionner(t: string, connu: number): Promise<{ trouve: boolean; repondu: boolean }> {
    const l = (await lire())?.l;
    if (!l) return { trouve: false, repondu: false };
    // Chaque envoi pas encore retrouvé à la porte (reconnu à son texte, après ce qui était connu à son envoi) : retrouvé,
    // ses bulles locales s'en vont ; sinon, elles restent visibles (un message jamais arrivé ne disparaît pas en silence).
    const retrouves = new Set<string>();
    for (const [id, p] of enAttente.current)
      if (l.some((x) => typeof x.id === "number" && x.id > p.connu && x.auteur === "titulaire" && x.texte === p.t)) {
        retrouves.add(id);
        enAttente.current.delete(id);
      }
    const nouveaux = l.filter((x) => typeof x.id === "number" && x.id > connu);
    // Des cartes arrivées par la relecture : leur état, relu (une connexion perdue pendant le tour, par exemple).
    if (nouveaux.some((x) => x.cartes?.length)) void relireEtats();
    const demande = nouveaux.findLastIndex((x) => x.auteur === "titulaire" && x.texte === t);
    if (demande < 0 && !retrouves.size) return { trouve: false, repondu: false };
    // Chaque message de la porte une seule fois, dans l'ordre ; puis les bulles locales encore en attente.
    setEchanges((e) => {
      const parId = new Map<number, Echange>();
      for (const x of [...e, ...nouveaux]) if (typeof x.id === "number") parId.set(x.id, x);
      const enregistres = [...parId.values()].sort((a, b) => (a.id as number) - (b.id as number));
      return [...enregistres, ...e.filter((x) => typeof x.id === "string" && !retrouves.has(x.id.replace(/-r$/, "")))];
    });
    if (demande < 0) return { trouve: false, repondu: false };
    return { trouve: true, repondu: nouveaux.slice(demande).some((x) => x.auteur === "clone") };
  }

  /** Après une réponse qui tarde : la porte est relue toutes les 20 secondes, 2 minutes au plus, jusqu'à la réponse. */
  function guetter(t: string, connu: number, local: string, tour: number, reste = 6) {
    if (reste <= 0) return;
    setTimeout(() => {
      // Un nouveau message est parti : on ne guette plus l'ancien (sa réponse viendra avec la relecture du nouveau).
      if (tour !== envois.current) return;
      void fusionner(t, connu).then(({ repondu }) => {
        if (tour !== envois.current) return;
        if (repondu) {
          setErreur((e) => (e === TC.sansReponse ? null : e));
          signalerReponse();
        } else guetter(t, connu, local, tour, reste - 1);
      });
    }, 20_000);
  }

  /** Un message à la porte : celui du champ, ou un message parti hors ligne, renvoyé (Réessayer). */
  async function envoyer(renvoi?: string) {
    const t = (renvoi ?? texte).trim();
    if (!t || !charge || attend || synchro) return;
    // Tout ce qui est à l'écran porte l'identifiant de la porte (relu après chaque réponse) : les messages d'après sont neufs.
    const connu = Math.max(0, ...echanges.map((x) => (typeof x.id === "number" ? x.id : 0)));
    const tour = ++envois.current;
    const local = `local-${tour}`;
    if (renvoi === undefined) {
      setTexte("");
      if (zone.current) zone.current.style.height = "auto";
    }
    setErreur(null);
    setEchanges((e) => [...e, { id: local, auteur: "titulaire", texte: t }]);
    // Hors ligne, rien ne part : la bulle le dit, avec « Réessayer » (la toile, .non-envoye).
    if (!navigator.onLine) return setNonEnvoyes((n) => new Set(n).add(local));
    enAttente.current.set(local, { t, connu });
    setAttend(true);
    setAnnonce(TC.enAttente);
    const r = await fetch("/api/clone/messages", { method: "POST", headers: { "content-type": "application/json", ...enteteCompte() }, body: JSON.stringify({ texte: t }) }).catch(() => null);
    const corps = (await r?.json().catch(() => null)) as { reponse?: string; erreur?: string; cartes?: unknown; attente?: string } | null;
    // La session expirée (la fenêtre le dit) : rien n'est parti ; le texte revient au champ, sans écraser ce qui a été tapé
    // depuis, et se garde jusqu'au retour. Le réseau tombé en route n'est pas « Non envoyé » : la porte a pu recevoir le
    // message, la suite le relit (plus bas).
    if (r?.status === 401) {
      setAttend(false);
      setAnnonce("");
      enAttente.current.delete(local);
      setEchanges((e) => e.filter((x) => x.id !== local));
      setTexte((avant) => rendu(avant, t));
      // Gardé tout de suite : la conversation peut être cachée (un autre écran ouvert), et son effet ne tourne plus.
      try {
        if (saisieDe(utilisateur) === null) garderSaisie(utilisateur, t);
      } catch {
        // le texte reste au moins dans le champ
      }
      return;
    }
    // Un refus clair (texte refusé, trop de messages) : rien n'est parti. La bulle s'efface et le texte revient au champ.
    if (r && (r.status === 400 || r.status === 429)) {
      setAttend(false);
      setAnnonce("");
      setEchanges((e) => e.filter((x) => x.id !== local));
      enAttente.current.delete(local);
      setTexte((avant) => rendu(avant, t));
      return setErreur(corps?.erreur ?? TC.erreurGenerale);
    }
    if (r?.ok) {
      // Le tour est fini (une réponse vide aussi : seules des actions) ; puis les identifiants de la porte, avant le suivant.
      setAttend(false);
      setAnnonce(corps?.reponse ?? "");
      const cartes = cartesConnexion(corps?.cartes);
      if (corps?.reponse || cartes.length) {
        setEchanges((e) => [...e, { id: `${local}-r`, auteur: "clone", texte: corps?.reponse ?? "", cartes }]);
        signalerReponse();
      }
      // Une application proposée : son état, avant qu'on n'y touche.
      if (cartes.length) void relireEtats();
      // Le clone attend désormais (crédits épuisés, plafond, essai fini) : l'écran se relit, avec l'avis et sans saisie.
      if (corps?.attente) router.refresh();
      setSynchro(true);
      // Relecture manquée : des bulles gardent un identifiant local, et un échec suivant ne pourra rien en déduire.
      incertain.current = !(await fusionner(t, connu)).trouve;
      setSynchro(false);
      return;
    }
    // Sinon (délai, panne), la porte a pu traiter le message : on relit la conversation, qui fait foi, plutôt que d'inviter à
    // le renvoyer. La bulle reste tant que la porte n'a pas enregistré la demande, et l'erreur tant qu'aucune réponse ne la
    // suit ; puis la porte est guettée. Après une relecture manquée, rien n'est déduit : la bulle reste, avec l'erreur.
    const repondu = !incertain.current && (await fusionner(t, connu)).repondu;
    setAttend(false);
    setAnnonce("");
    if (repondu) signalerReponse();
    else {
      setErreur(TC.sansReponse);
      if (!incertain.current) guetter(t, connu, local, tour);
    }
  }

  return (
    <>
      <p className="sr-only" aria-live="polite">{annonce}</p>
      <div ref={defile} className={FIL}>
        <div className={COLONNE}>
          {plusAnciens && (
            <button type="button" onClick={() => void remonter()} className="self-center rounded-full px-3 py-1 text-[12.5px] font-medium text-c-texte-3 hover:bg-c-carte hover:text-c-texte">
              {TC.plusAnciens}
            </button>
          )}
          {illisible ? (
            <Panne
              texte={TC.conversationIndisponible}
              reessayer={() => {
                setIllisible(false);
                charger();
              }}
            />
          ) : (
            charge && !echanges.length && <VisageClone className="flotte mx-auto mt-[12vh] size-[120px]" />
          )}
          {echanges.map((m) =>
            m.auteur === "titulaire" ? (
              <Fragment key={m.id}>
                <MessageMoi>{m.texte}</MessageMoi>
                {nonEnvoyes.has(String(m.id)) && (
                  <p className="-mt-1 mb-0 flex items-center justify-end gap-2.5 text-[13px] leading-[18px] font-medium text-c-rouge">
                    {TC.nonEnvoye}
                    {/* Pas pendant un autre envoi : la bulle partirait sans que le message ne parte. */}
                    <button
                      type="button"
                      disabled={!charge || attend || synchro}
                      className="text-c-texte hover:underline disabled:opacity-40 disabled:hover:no-underline"
                      onClick={() => {
                        setEchanges((e) => e.filter((x) => x.id !== m.id));
                        setNonEnvoyes((n) => {
                          const reste = new Set(n);
                          reste.delete(String(m.id));
                          return reste;
                        });
                        void envoyer(m.texte);
                      }}
                    >
                      {TC.reessayer}
                    </button>
                  </p>
                )}
              </Fragment>
            ) : (
              <MessageClone
                key={m.id}
                cartes={m.cartes?.map((c) => (
                  <CarteApp key={c.service} carte={c} etat={etats.get(c.service)} relire={relireEtats} retour={retourCarte?.service === c.service ? retourCarte.retour : null} />
                ))}
              >
                {m.texte.trim() ? m.texte : null}
              </MessageClone>
            ),
          )}
          {attend && <CloneEcrit />}
          {erreur && <p role="alert" className="m-0 text-center text-[13px] text-c-texte-2">{erreur}</p>}
          <div ref={fond} />
        </div>
      </div>
      {!cloneAttend && <Saisie ref={zone} texte={texte} ecrire={setTexte} envoyer={() => void envoyer()} peutEnvoyer={!!texte.trim() && charge && !attend && !synchro} />}
    </>
  );
}
