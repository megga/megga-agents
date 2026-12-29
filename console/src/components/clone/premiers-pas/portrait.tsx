"use client";

import "./portrait.css";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { flushSync } from "react-dom";
import { reagir } from "@/components/nilo/vivant";
import { BORNES_PORTRAIT, type ChoixPortrait, type ClePortrait, LIMITES, lirePortrait, type Portrait as Calcul } from "@/lib/clone-premiers-pas";
import { CATEGORIES, plat, SPECIALISTES, specialiste } from "@/lib/clone-specialistes";
import { TC } from "@/lib/textes-clone";
import { Bouton, Ecran, Fa, LienDiscret, Pied } from "../onboarding/coquille";
import { appeler, enSortie } from "./garde";

// Le Portrait (écran 7 de l'onboarding K, lot O5b ; pré-production validée par Julien le 20.12.2026, pp-7 et pp-etat-7-vide) :
// le travail repris et son « Corriger » (retour à l'écran 3, puis un nouveau calcul), les tâches repérées en puces et « Autre
// chose » (le clone), les agents proposés (0 à 3, à cocher) et « Ajouter » (les 283), le livrable et son « Corriger ». La porte
// calcule (POST /accueil/portrait) ; l'écran la relit toutes les 1,75 s, 90 s au plus, les formes de la pré-production à la
// place de ce qui vient. « Continuer » reste toujours possible : le Portrait n'enferme jamais le client.

const P = TC.premiersPas;
const T = P.portrait;
/** La porte relue toutes les 1,75 s ; 90 s au plus par calcul. */
const PAS_MS = 1750;
const DUREE_MAX_MS = 90_000;
/** Les formes du calcul (pré-production : .sq à 92, 78, 64 et 40 %). */
const FORMES_LIVRABLE = ["92%", "78%", "64%", "40%"];

type Lu = { calcul: Calcul } | { vide: true } | { panne: true };

/** Lire une réponse des routes du Portrait. */
async function lire(r: Response | null): Promise<Lu> {
  if (!r?.ok) return { panne: true };
  const p = lirePortrait(await r.json().catch(() => null));
  if (!p) return { panne: true };
  return p.vide ? { vide: true } : { calcul: p };
}

const enAttente = (e: string) => e === "attente" || e === "en_cours";
/** L'état d'une étape ; un métier vide n'a pas d'étapes (l'équipe vient des outils) : elle est faite. */
const etapeDe = (c: Calcul, k: ClePortrait) => c.etapes.find((e) => e.cle === k)?.etat ?? "fait";
/** L'équipe et les tâches sont arrivées, et il y a de quoi choisir. */
const aChoisir = (c: Calcul) => etapeDe(c, "analyse") !== "echec" && etapeDe(c, "equipe") === "fait" && c.equipe.length + c.taches.length > 0;
/** Le calcul fini : plus rien en cours, ni étape ni livrable. */
const fini = (c: Calcul) => !c.etapes.some((e) => enAttente(e.etat)) && !enAttente(c.livrable.etat);

/** Le mot m ouvre-t-il un mot de t ? (la recherche de la toile, clone-specialistes.ts) */
function debutMot(t: string, m: string): boolean {
  for (let i = t.indexOf(m); i >= 0; i = t.indexOf(m, i + 1)) if (i === 0 || !/[a-z0-9]/.test(t[i - 1])) return true;
  return false;
}
const PLATS = SPECIALISTES.map((s) => `${plat(s.nom)} ${plat(s.phrase)} ${plat(CATEGORIES[s.categorie]?.nom ?? "")}`);
/** Les 283, ou ceux dont chaque mot tapé ouvre un mot du nom, de la phrase ou de la catégorie. */
function filtrer(q: string) {
  const mots = plat(q.trim()).split(/[\s,;:.!?«»"()/]+/).filter(Boolean);
  return mots.length ? SPECIALISTES.filter((_, i) => mots.every((m) => debutMot(PLATS[i], m))) : SPECIALISTES;
}

export function Portrait({ utilisateur, travail, outils, vide, corrigerTravail, continuer }: {
  utilisateur: string;
  /** Le métier tel que le client l'a écrit (vide si l'écran 3 est passé) : repris tel quel dans le résumé. */
  travail: string;
  outils: string[];
  /** Écrans 3 et 4 passés : rien à calculer, la porte n'est pas appelée. */
  vide: boolean;
  /** « Corriger » du travail : l'écran 3 ; au retour, un nouveau calcul. */
  corrigerTravail: () => void;
  /** « Continuer » : les choix du Portrait (null : rien à envoyer), puis la construction. */
  continuer: (c: ChoixPortrait | null) => void;
}) {
  const [calcul, setCalcul] = useState<Calcul | null>(null);
  const [sansRien, setSansRien] = useState(vide);
  const [panne, setPanne] = useState(false);
  // Le calcul a passé 90 s : ce qui n'est pas venu se dit comme un échec ; « Réessayer » le relance.
  const [tropLong, setTropLong] = useState(false);
  const [choisis, setChoisis] = useState<string[]>([]);
  const [ajoutes, setAjoutes] = useState<string[]>([]);
  const [taches, setTaches] = useState<number[]>([]);
  const [autre, setAutre] = useState("");
  const [autreOuvert, setAutreOuvert] = useState(false);
  const [liste, setListe] = useState(false);
  const [q, setQ] = useState("");
  const [correction, setCorrection] = useState<string | null>(null);
  const [corrige, setCorrige] = useState(false);
  const [occupe, setOccupe] = useState(false);
  // La limite des spécialistes cochés atteinte : le refus se dit dans la région de statut.
  const [refusLimite, setRefusLimite] = useState(false);
  // « Réessayer » : la section relancée, qui reprend la main quand elle arrive (son étiquette).
  const relancee = useRef<"equipe" | "livrable" | null>(null);
  const boutonCorriger = useRef<HTMLButtonElement>(null);
  // La clé du calcul montré : une autre clé (le travail corrigé, un calcul relancé) remet les tâches cochées à zéro.
  const [cleVue, setCleVue] = useState<string | null>(null);
  if (calcul && calcul.cle !== cleVue) {
    setCleVue(calcul.cle);
    if (cleVue !== null) setTaches([]);
  }

  const vivant = useRef(true);
  // Nilo a déjà ouvert les mains devant les propositions : une fois par arrivée sur l'écran.
  const donne = useRef(false);
  const tic = useRef<ReturnType<typeof setTimeout>>(undefined);
  const debut = useRef(0);
  const champAutre = useRef<HTMLInputElement>(null);
  const champListe = useRef<HTMLInputElement>(null);
  const boutonAjout = useRef<HTMLButtonElement>(null);
  const champCorrection = useRef<HTMLInputElement>(null);

  /** Montrer ce que la porte rend, puis la relire tant que le calcul n'est pas fini (90 s au plus). */
  const suivre = useCallback(
    function prendre(lu: Lu) {
      clearTimeout(tic.current);
      if (!vivant.current || enSortie()) return;
      if ("vide" in lu) return setSansRien(true);
      if ("panne" in lu) return setPanne(true);
      setPanne(false);
      setCalcul(lu.calcul);
      if (!donne.current && aChoisir(lu.calcul)) {
        donne.current = true;
        reagir("donnez");
      }
      if (fini(lu.calcul)) return;
      if (Date.now() - debut.current > DUREE_MAX_MS) return setTropLong(true);
      tic.current = setTimeout(() => {
        void appeler(utilisateur, "/api/clone/premiers-pas/portrait").then(lire).then(prendre);
      }, PAS_MS);
    },
    [utilisateur],
  );

  /** Lancer le calcul (ou reprendre celui qui est gardé pour ces entrées). */
  const lancer = useCallback(async () => {
    clearTimeout(tic.current);
    debut.current = Date.now();
    setTropLong(false);
    const r = await appeler(utilisateur, "/api/clone/premiers-pas/portrait", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ travail, outils }),
    });
    suivre(await lire(r));
  }, [utilisateur, travail, outils, suivre]);

  const depart = useRef(lancer);
  useEffect(() => {
    depart.current = lancer;
  });
  useEffect(() => {
    vivant.current = true;
    const t = vide ? undefined : setTimeout(() => void depart.current(), 0);
    return () => {
      vivant.current = false;
      clearTimeout(t);
      clearTimeout(tic.current);
    };
  }, [vide]);

  async function reessayer(section: "equipe" | "livrable") {
    if (occupe) return;
    relancee.current = section;
    setOccupe(true);
    try {
      await lancer();
    } finally {
      if (vivant.current) setOccupe(false);
    }
  }

  // « Réessayer » réussi : la main va à l'étiquette de la section arrivée.
  useEffect(() => {
    const k = relancee.current;
    if (!k || !calcul) return;
    const vient = k === "equipe" ? enAttente(etapeDe(calcul, "equipe")) || enAttente(etapeDe(calcul, "analyse")) : enAttente(calcul.livrable.etat);
    if (vient) return;
    relancee.current = null;
    const echec = k === "equipe" ? etapeDe(calcul, "analyse") === "echec" || etapeDe(calcul, "equipe") === "echec" : calcul.livrable.etat === "echec";
    if (!echec) document.getElementById(`portrait-${k}`)?.focus({ preventScroll: true });
  }, [calcul]);

  async function envoyerCorrection() {
    const texte = (correction ?? "").trim();
    if (!texte || occupe) return;
    setOccupe(true);
    try {
      clearTimeout(tic.current);
      debut.current = Date.now();
      setTropLong(false);
      const r = await appeler(utilisateur, "/api/clone/premiers-pas/portrait/corriger", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ correction: texte }),
      });
      if (!vivant.current) return;
      const lu = await lire(r);
      // Refusée (le plafond, sans adresse) : le livrable d'avant reste ; « Corriger » ne revient pas.
      setCorrige(true);
      setCorrection(null);
      if ("calcul" in lu) suivre(lu);
      // La main revient au titre du livrable : le champ et son bouton sont partis.
      document.getElementById("portrait-livrable")?.focus({ preventScroll: true });
    } finally {
      if (vivant.current) setOccupe(false);
    }
  }

  const basculer = (id: string) => {
    if (!choisis.includes(id) && choisis.length >= BORNES_PORTRAIT.specialistes) return setRefusLimite(true);
    setRefusLimite(false);
    setChoisis((c) => (c.includes(id) ? c.filter((x) => x !== id) : [...c, id]));
  };
  const ajouter = (id: string) => {
    if (!choisis.includes(id) && choisis.length >= BORNES_PORTRAIT.specialistes) return setRefusLimite(true);
    basculer(id);
    if (!calcul?.equipe.some((e) => e.specialiste === id)) setAjoutes((a) => (a.includes(id) ? a : [...a, id]));
  };
  // Les 283, sans ceux que l'équipe montre déjà (proposés ou ajoutés) : un spécialiste n'apparaît qu'une fois à l'écran.
  const dejaLa = calcul?.equipe;
  const trouves = useMemo(
    () => (liste ? filtrer(q).filter((s) => !dejaLa?.some((e) => e.specialiste === s.id) && !ajoutes.includes(s.id)) : []),
    [liste, q, dejaLa, ajoutes],
  );
  const fermerListe = () => {
    flushSync(() => setListe(false));
    boutonAjout.current?.focus();
  };

  function partir() {
    if (!calcul || sansRien) return continuer(null);
    const proposes = calcul.equipe.map((e) => e.specialiste);
    // Les proposés d'abord, dans l'ordre de la porte, puis ceux ajoutés, dans l'ordre de l'ajout.
    const specialistes = [...proposes, ...ajoutes].filter((id, i, t) => choisis.includes(id) && t.indexOf(id) === i);
    continuer({
      cle: calcul.cle,
      specialistes,
      taches: calcul.taches.map((t) => t.rang).filter((r) => taches.includes(r)),
      autre: autre.trim(),
      livrable: calcul.livrable.etat === "fait",
    });
  }

  const pied = (
    <Pied>
      <Bouton onClick={partir}>{TC.continuer}</Bouton>
    </Pied>
  );

  // Écrans 3 et 4 passés (pp-etat-7-vide) : ce qui manque, et « Continuer ».
  if (sansRien)
    return (
      <Ecran titre={T.titre} pied={pied}>
        <p className="ob-lib">{T.vide}</p>
        <p role="status" className="ob-cache" />
      </Ecran>
    );

  // Les étapes : l'équipe et les tâches viennent ensemble (analyse puis équipe), le livrable après.
  // Une lecture en panne, ou 90 s passées, arrête la relecture : ce qui n'est pas venu se dit comme un échec, avec « Réessayer ».
  const arrete = panne || tropLong;
  const etatEquipe = !calcul ? (panne ? "echec" : "en_cours") : etapeDe(calcul, "analyse") === "echec" ? "echec" : etapeDe(calcul, "equipe");
  const equipeEchec = etatEquipe === "echec" || (arrete && enAttente(etatEquipe));
  const equipeVient = !equipeEchec && enAttente(etatEquipe);
  const livrable = calcul?.livrable;
  const livrableEchec = !!livrable && (livrable.etat === "echec" || (arrete && enAttente(livrable.etat)));
  const proposes = calcul && !equipeVient && !equipeEchec ? calcul.equipe : [];
  const lignesAjoutees = ajoutes.filter((id) => !proposes.some((e) => e.specialiste === id));
  const tachesVues = calcul && !equipeVient && !equipeEchec ? calcul.taches : [];
  // Le livrable : rien quand il n'y en aura pas (absent) ; ses formes tant qu'il vient (ou que l'équipe vient encore).
  const avecLivrable = !equipeEchec && (equipeVient ? !calcul || calcul.livrable.etat !== "absent" : !!livrable && livrable.etat !== "absent");
  const livrableVient = equipeVient || (!!livrable && enAttente(livrable.etat) && !livrableEchec);
  const peutCorriger = !!livrable && livrable.etat === "fait" && calcul!.restantes > 0 && !corrige && !livrableVient;
  // La région de statut, une seule, montée dès l'arrivée : en cours, puis prêt, échec ou plafond.
  const annonce = refusLimite
    ? T.statutLimite
    : equipeVient || livrableVient
      ? T.statutEnCours
      : equipeEchec || livrableEchec
        ? T.statutEchec
        : livrable?.etat === "plafond"
          ? T.statutPlafond
          : calcul
            ? T.statutPret
            : "";

  return (
    <Ecran titre={T.titre} pied={pied}>
      <p role="status" className="ob-cache">
        {annonce}
      </p>
      {travail && (
        <div className="ob-pt-resume">
          <span className="ob-lib" id="portrait-travail">
            {P.travail}
          </span>
          <p>{travail}</p>
          {/* Le lien discret de la coquille, décrit par son libellé : deux « Corriger » se distinguent au lecteur d'écran. */}
          <button type="button" className="ob-lien" aria-describedby="portrait-travail" onClick={corrigerTravail}>
            {TC.corriger}
          </button>
        </div>
      )}

      {/* Le clone d'abord, puis les agents (docs/clones-et-agents.md) : la pré-production du 20.12.2026 avait l'ordre inverse. */}
      {(equipeVient || tachesVues.length > 0) && (
        <>
          <span className="ob-lib" id="portrait-taches">
            {T.taches}
          </span>
          <div className="ob-puces ob-pt-puces" role="group" aria-labelledby="portrait-taches">
            {equipeVient ? (
              <span className="contents" aria-busy="true">
                {["150px", "118px"].map((l) => (
                  <span key={l} aria-hidden className="ob-pt-puce-forme" style={{ "--l": l } as React.CSSProperties} />
                ))}
              </span>
            ) : (
              tachesVues.map((t) => (
                  <button
                    key={t.rang}
                    type="button"
                    className="ob-puce ob-pt-arrive"
                    aria-pressed={taches.includes(t.rang)}
                    onClick={() => setTaches((x) => (x.includes(t.rang) ? x.filter((y) => y !== t.rang) : [...x, t.rang]))}
                  >
                    {t.texte}
                  </button>
                ))
            )}
            {!autreOuvert && (
              <button
                type="button"
                className="ob-puce ob-plus"
                onClick={() => {
                  // Le champ prend la place de la puce, et la main.
                  flushSync(() => setAutreOuvert(true));
                  champAutre.current?.focus();
                }}
              >
                <Fa nom="plus" />
                {P.autreChose}
              </button>
            )}
          </div>
        </>
      )}
      {/* Ouvert, le champ reste, même si l'équipe échoue ensuite : ce qui y est écrit ne se perd pas. */}
      {autreOuvert && (
        <label className="ob-ch">
          <span className="ob-lib">{T.autre}</span>
          <input ref={champAutre} type="text" autoComplete="off" maxLength={LIMITES.autre} value={autre} onChange={(e) => setAutre(e.target.value)} className="ob-in" />
        </label>
      )}

      <span className="ob-lib ob-pt-etiquette" id="portrait-equipe" tabIndex={-1}>
        {T.equipe}
      </span>
      <div className="ob-lignes" role="group" aria-labelledby="portrait-equipe">
        {equipeVient && (
          <div className="ob-lignes ob-pt-formes" aria-busy="true">
            {[0, 1, 2].map((k) => (
              <div key={`forme-${k}`} className="ob-pt-spec ob-pt-forme" aria-hidden>
                <span className="ob-pt-tuile" />
                <span className="ob-pt-t">
                  <span className="ob-pt-sq" style={{ "--l": ["46%", "38%", "52%"][k] } as React.CSSProperties} />
                  <span className="ob-pt-sq" style={{ "--l": ["72%", "64%", "58%"][k] } as React.CSSProperties} />
                </span>
              </div>
            ))}
          </div>
        )}
        {equipeEchec && (
          <div className="flex items-center justify-between gap-3">
            <span className="ob-lib">{T.echec}</span>
            <Bouton second eteint={occupe} onClick={() => void reessayer("equipe")}>
              {TC.reessayer}
            </Bouton>
          </div>
        )}
        {proposes.map((e) => (
          <Ligne key={e.specialiste} ou="eq" id={e.specialiste} sous={e.tache} coche={choisis.includes(e.specialiste)} basculer={() => basculer(e.specialiste)} />
        ))}
        {lignesAjoutees.map((id) => (
          <Ligne key={id} ou="eq" id={id} coche={choisis.includes(id)} basculer={() => basculer(id)} />
        ))}
        <div>
          <button
            ref={boutonAjout}
            type="button"
            className="ob-pt-spec ob-pt-ajout"
            aria-expanded={liste}
            aria-controls="portrait-liste"
            onClick={() => {
              if (liste) return fermerListe();
              flushSync(() => setListe(true));
              champListe.current?.focus();
            }}
          >
            <span className="ob-pt-tuile" aria-hidden>
              <Fa nom="plus" />
            </span>
            <span className="ob-pt-t">
              <span>{TC.marketplace.ajouter}</span>
              <small>{TC.marketplace.compte(SPECIALISTES.length)}</small>
            </span>
          </button>
        </div>
      </div>
      {liste && (
        <div
          className="ob-liste-d ob-pt-liste"
          id="portrait-liste"
          onKeyDown={(e) => {
            // Échap ferme la liste d'où que soit la main dedans.
            if (e.key === "Escape") {
              e.preventDefault();
              fermerListe();
            }
          }}
        >
          <label className="ob-in ob-chercher">
            <Fa nom="loupe" className="ob-loupe" />
            <input
              ref={champListe}
              type="search"
              autoComplete="off"
              spellCheck={false}
              maxLength={60}
              placeholder={T.chercher}
              aria-label={T.chercher}
              value={q}
              onChange={(e) => setQ(e.target.value)}
            />
          </label>
          <div className="ob-opts-w">
            <div className="ob-opts" role="group" aria-label={TC.marketplace.ajouter}>
              {trouves.map((s) => (
                <Ligne key={s.id} ou="li" id={s.id} sous={s.phrase} coche={choisis.includes(s.id)} basculer={() => ajouter(s.id)} />
              ))}
            </div>
            <p role="status" className={trouves.length ? "ob-cache" : "ob-vide-res"}>
              {trouves.length ? "" : P.aucunResultat}
            </p>
          </div>
        </div>
      )}

      {avecLivrable && (
        <>
          <span className="ob-lib ob-pt-etiquette" id="portrait-livrable" tabIndex={-1}>
            {T.livrable}
          </span>
          <div className="ob-pt-preuve" aria-busy={livrableVient || undefined}>
            {peutCorriger && correction === null && (
              <button
                ref={boutonCorriger}
                type="button"
                className="ob-lien"
                aria-describedby="portrait-livrable"
                onClick={() => {
                  flushSync(() => setCorrection(""));
                  champCorrection.current?.focus();
                }}
              >
                {TC.corriger}
              </button>
            )}
            {/* Le même calcul renvoyé : la porte, voyant la même clé et le livrable en échec, ne relance que le livrable (202,
                ou le plafond en 200). L'équipe et les choix restent ; la relecture reprend. */}
            {livrableEchec && (
              <LienDiscret onClick={() => void reessayer("livrable")} disabled={occupe}>
                {TC.reessayer}
              </LienDiscret>
            )}
            {livrableVient ? (
              FORMES_LIVRABLE.map((l) => <span key={l} aria-hidden className="ob-pt-sq" style={{ "--l": l } as React.CSSProperties} />)
            ) : livrableEchec ? (
              <p className="ob-lib">{T.echec}</p>
            ) : livrable?.texte ? (
              <p className="ob-pt-texte ob-pt-arrive">{livrable.texte}</p>
            ) : (
              <p className="ob-lib">{livrable?.etat === "plafond" ? T.plafond : T.echec}</p>
            )}
          </div>
          {correction !== null && (
            <div className="ob-pt-corriger">
              <input
                ref={champCorrection}
                type="text"
                autoComplete="off"
                aria-label={T.correction}
                placeholder={T.correction}
                maxLength={BORNES_PORTRAIT.correction}
                value={correction}
                onChange={(e) => setCorrection(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Enter") {
                    e.preventDefault();
                    void envoyerCorrection();
                  } else if (e.key === "Escape") {
                    // La main revient au « Corriger » du livrable.
                    flushSync(() => setCorrection(null));
                    boutonCorriger.current?.focus();
                  }
                }}
                className="ob-in"
              />
              <Bouton second eteint={!correction.trim()} occupe={occupe} onClick={() => void envoyerCorrection()}>
                {TC.corriger}
              </Bouton>
            </div>
          )}
        </>
      )}
    </Ecran>
  );
}

/** Une ligne de l'équipe (pré-production, .spec) : la tuile (vide, comme la pré-production), le nom français, la tâche (ou la phrase), la case. */
// La case est nommée « Ajouter » (caché) et le nom du spécialiste, comme la pré-production ; la tâche la décrit.
function Ligne({ ou, id, sous, coche, basculer }: { ou: "eq" | "li"; id: string; sous?: string; coche: boolean; basculer: () => void }) {
  const s = specialiste(id);
  const k = `pt-${ou}-${id}`;
  return (
    <label className="ob-pt-spec">
      <span className="ob-pt-tuile" aria-hidden />
      <span className="ob-pt-t">
        <span id={`${k}-nom`}>{s?.nom ?? id}</span>
        {sous && <small id={`${k}-sous`}>{sous}</small>}
      </span>
      <span className="ob-case">
        <span className="ob-cache" id={`${k}-aj`}>
          {TC.marketplace.ajouter}
        </span>
        <input type="checkbox" checked={coche} onChange={basculer} aria-labelledby={`${k}-aj ${k}-nom`} aria-describedby={sous ? `${k}-sous` : undefined} />
        <b>
          <Fa nom="coche" className="size-[11px] fill-current" />
        </b>
      </span>
    </label>
  );
}
