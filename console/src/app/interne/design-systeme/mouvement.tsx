// La section Mouvement : le socle commun puis les profils onboarding, site et logiciel. Chaque fiche montre ses jetons
// (noms tirés de tokens.json par le générateur, valeurs lues dans la page), quand s'en servir, son mouvement réduit, et
// une démonstration qui emploie ces mêmes jetons. Les gestes sont dans mouvement-gestes.tsx.
import type { CSSProperties, ReactNode } from "react";
import LISTE from "@/design/mouvement.json";
import { Ic } from "./icones";
import { Lg } from "./pieces";
import { T } from "./textes";
import { DS } from "./textes-page";
import { MV, type Demo, type Fiche } from "./textes-mouvement";

const D = MV.d;
// Les hauteurs des quatre barres de la dictée, de --h à --h2 (PP l.433) ; leurs durées sont des jetons.
const BARRES = [[0.5, 1], [1, 0.45], [0.7, 0.95], [0.35, 0.75]] as const;
const JETONS = LISTE as Record<string, string[]>;

const Rejouer = () => (
  <button type="button" className="ds-rejouer" aria-label={DS.rejouer} data-mv="rejouer"><Ic n="rotate-right" /></button>
);
const Puce = ({ act, children, on }: { act: string; children: ReactNode; on?: boolean }) => (
  <button type="button" className="ds-puce ds-mv-commande" aria-pressed={on ? "true" : "false"} data-mv={act}>{children}</button>
);
const Bascule = ({ cls }: { cls?: string }) => (
  <div className={`ds-bascule${cls ? ` ${cls}` : ""}`}>
    <span className="ds-bascule-pastille" aria-hidden="true" />
    <button type="button" aria-pressed="true" data-t={D.mois}><span>{D.mois}</span></button>
    <button type="button" aria-pressed="false" data-t={D.annee}><span>{D.annee}</span></button>
  </div>
);

/* Les démonstrations : la scène, et ses commandes à droite. */
const DEMOS: Record<Demo, () => ReactNode> = {
  survol: () => <><a className="ds-lien ds-mv-lien" href="#mouvement" data-lien="">{D.passer}</a><button type="button" className="ds-bouton ds-mv-survol">{D.continuer}</button></>,
  focus: () => <><button type="button" className="ds-bouton second ds-mv-focus">{D.passer}</button><button type="button" className="ds-puce ds-mv-focus">{D.mois}</button><button type="button" className="ds-bouton ds-mv-focus">{D.continuer}</button></>,
  champ: () => <input className="ds-champ ds-mv-champ" type="text" placeholder={D.prenom} aria-label={D.prenom} />,
  option: () => <div className="ds-liste-d ds-mv-options"><div className="ds-opts ds-mv-opts" role="listbox" aria-label={T.pays}>{D.pays.map((p) => <div key={p} role="option" aria-selected="false" tabIndex={-1}>{p}</div>)}</div></div>,
  appui: () => (
    <>
      <button type="button" className="ds-micro ds-mv-micro" aria-label={T.dicter}><b><Ic n="microphone" /></b></button>
      <button type="button" className="ds-bouton ds-mv-appui">{D.continuer}</button>
    </>
  ),
  entree: () => (
    <div className="ds-mv-cible ds-mv-entree"><p className="ds-titre-30">{D.entreeTitre}</p><span className="ds-mv-bloc" /></div>
  ),
  coche: () => <label className="ds-case ds-mv-case"><input type="checkbox" /><b><Ic n="check" /></b><span>{D.accepter}</span></label>,
  selection: () => (
    <div className="ds-outils ds-mv-outils" role="group" aria-label={D.entreeTitre}>
      {(["gmail", "outlook", "googlecalendar", "trello"] as const).map((n) => (
        <button key={n} type="button" className="ds-outil" role="checkbox" aria-checked="false" data-choix=""><Lg n={n} p={`mv-${n}-`} /></button>
      ))}
    </div>
  ),
  bascule: () => <Bascule cls="ds-mv-bascule" />,
  egaliseur: () => (
    <button type="button" className="ds-micro ds-mv-ega" aria-pressed="false" aria-label={T.dicter} data-micro="" data-mv-continu="">
      <b><Ic n="microphone" /><span className="ds-barres" aria-hidden="true">
        {BARRES.map(([h, h2], k) => <i key={k} style={{ "--h": h, "--h2": h2, "--d": `calc(var(--ds-mouvement-onboarding-egaliseur-barre-${k + 1}) * var(--k))` } as CSSProperties} />)}
      </span></b>
    </button>
  ),
  chargement: () => (
    <button type="button" className="ds-bouton ds-mv-charge" data-mv="charge" data-mv-continu="">
      <span className="ds-texte">{D.continuer}</span><span className="ds-mvt" aria-hidden="true"><i /></span>
    </button>
  ),
  "site-survol": () => <><button type="button" className="ds-puce ds-mv-site-puce">{D.mois}</button><button type="button" className="ds-bouton ds-mv-site-survol">{D.continuer}</button></>,
  "site-appui": () => <><button type="button" className="ds-puce ds-mv-etiquette">{D.etiquettes[1]}</button><button type="button" className="ds-mv-carte-appui">{D.carteSupport}</button></>,
  titre: () => (
    <div className="ds-mv-cible ds-mv-titre">
      <p className="ds-titre-30">{D.titre.map((l) => <span key={l} className="ds-mv-ligne"><span>{l}</span></span>)}</p>
      <p className="ds-mv-ligne ds-mv-sous ds-corps-16"><span>{D.sous}</span></p>
      <span className="ds-bouton ds-mv-fondu" aria-hidden="true">{D.continuer}</span>
    </div>
  ),
  media: () => <div className="ds-mv-cible ds-mv-medias"><span className="ds-mv-media"><b /></span><span className="ds-mv-media pied"><b /></span></div>,
  ouverture: () => (
    <div className="ds-mv-cible ds-mv-ouverture">
      <span className="ds-mv-icone"><svg viewBox="0 0 40 40" aria-hidden="true"><circle cx="20" cy="20" r="17" /><path d="M12 20.5l5.5 5.5L28 15" /></svg></span>
      <span className="ds-mv-ligne ds-titre-30"><span>{D.chapitre}</span></span>
    </div>
  ),
  perspective: () => <div className="ds-mv-cible ds-mv-perspective"><p className="ds-titre-30"><span className="ds-mv-ligne"><span>{D.phrase}</span></span></p></div>,
  panneau: () => <div className="ds-mv-panneau" data-mv-etat="sorti"><b /></div>,
  atouts: () => (
    <ul className="ds-mv-cible ds-mv-atouts">
      {D.atouts.map((a, i) => <li key={a} className="ds-mv-ligne" style={{ "--i": i } as CSSProperties}><span>{a}</span></li>)}
    </ul>
  ),
  integrations: () => (
    <div className="ds-mv-cible ds-mv-pieces">
      {(["dropbox", "hubspot", "stripe", "whatsapp"] as const).map((n, i) => (
        <span key={n} className="ds-mv-piece" style={{ "--t": `calc(var(--ds-mouvement-site-integrations-decalage) + ${["0ms", "var(--ds-l-mv-pas-2)", "var(--ds-l-mv-pas-3)", "var(--ds-l-mv-pas-4)"][i]})` } as CSSProperties}><Lg n={n} p={`mvi-${n}-`} /></span>
      ))}
    </div>
  ),
  graphite: () => <div className="ds-mv-graphite" data-mv-etat="eteint"><b /><span className="ds-mv-bloc" /></div>,
  accordeon: () => (
    <div className="ds-mv-questions">
      {D.questions.map((q) => (
        <div key={q} className="ds-mv-question">
          <button type="button" aria-expanded="false" data-mv="question"><span>{q}</span><Ic n="chevron-down" /></button>
          <div className="ds-mv-reponse"><div><span className="ds-sq" style={{ "--l": "80%" } as CSSProperties} /><span className="ds-sq" style={{ "--l": "55%" } as CSSProperties} /></div></div>
        </div>
      ))}
    </div>
  ),
  liste: () => (
    <div className="ds-mv-sujet">
      <button type="button" className="ds-champ ds-mv-sujet-bouton" aria-expanded="false" aria-haspopup="listbox" aria-controls="ds-mv-sujet-liste" data-mv="sujet"><span className="ds-indice">{D.sujet}</span><Ic n="chevron-down" className="ds-chev" /></button>
      <div className="ds-mv-sujet-liste" id="ds-mv-sujet-liste" role="listbox" aria-label={D.sujet}>{D.sujets.map((s) => <div key={s} role="option" aria-selected="false" tabIndex={-1}>{s}</div>)}</div>
    </div>
  ),
  carte: () => (
    <>
      <a className="ds-mv-carte-support" href="#mouvement" data-lien=""><span className="ds-mv-carte-icone"><Lg n="gmail" p="mvc-gm-" /></span><span>{D.carteSupport}</span><Ic n="arrow-right" className="ds-mv-fleche" /></a>
      <a className="ds-mv-carte-blog" href="#mouvement" data-lien=""><span className="ds-mv-carte-image"><b /></span><span>{D.carteBlog}</span></a>
    </>
  ),
  filtre: () => (
    <div className="ds-mv-filtre">
      <div className="ds-puces">{D.etiquettes.map((e, k) => <button key={e} type="button" className="ds-puce" aria-pressed={k === 0 ? "true" : "false"} data-mv="filtre" data-f={k === 0 ? "" : e}>{e}</button>)}</div>
      <div className="ds-mv-articles">{D.articles.map(([e, t]) => <span key={t} className="ds-mv-article" data-e={e}><b /><span>{t}</span></span>)}</div>
    </div>
  ),
  "site-bascule": () => <><Bascule cls="ds-mv-bascule" /><Bascule cls="ds-mv-bascule site" /></>,
  defile: () => (
    <div className="ds-mv-defile" data-mv-continu="">
      <div className="ds-mv-defile-rang">{[0, 1].map((r) => (["gmail", "outlook", "hubspot", "stripe", "trello", "dropbox"] as const).map((n) => <span key={`${r}-${n}`} className="ds-mv-tuile" aria-hidden={r === 1 ? "true" : undefined}><Lg n={n} p={`mvd${r}-${n}-`} /></span>))}</div>
    </div>
  ),
  flottement: () => (
    <div className="ds-mv-flotte" data-mv-continu="">
      {["var(--ds-mouvement-site-flottement-decalage)", "var(--ds-l-mv-flotte-2)", "var(--ds-l-mv-flotte-3)"].map((d) => <span key={d} className="ds-mv-tuile" style={{ "--dl": d } as CSSProperties}><b /></span>)}
    </div>
  ),
  caret: () => <span className="ds-champ ds-mv-caret" data-mv-continu=""><span>{D.prenom}</span><i /></span>,
  message: () => (
    <div className="ds-mv-fil">
      <p className="ds-mv-msg">{D.message}</p>
    </div>
  ),
  depliage: () => (
    <div className="ds-mv-echange">
      <button type="button" aria-expanded="false" data-mv="deplier">
        <span>{D.echange[0]}</span>
        <Ic n="chevron-right" className="ds-mv-ferme" /><Ic n="chevron-down" className="ds-mv-ouvre" />
      </button>
      <div className="ds-mv-detail"><div><p>{D.echange[1]}</p></div></div>
    </div>
  ),
  fiche: () => (
    <div className="ds-mv-cadre-fiche" data-mv-etat="ferme">
      <div className="ds-mv-conv"><span className="ds-libelle-14">{D.conversation}</span><span className="ds-sq" style={{ "--l": "70%" } as CSSProperties} /><span className="ds-sq" style={{ "--l": "45%" } as CSSProperties} /></div>
      <aside className="ds-mv-fiche" aria-label={D.fiche}><div><span className="ds-mv-tete" /><b className="ds-libelle-14">{D.agent}</b><span className="ds-note-13 ds-texte-2">{D.specialite}</span></div></aside>
    </div>
  ),
  fenetre: () => (
    <div className="ds-mv-scene-fen" data-mv-etat="ferme">
      <span className="ds-sq" style={{ "--l": "60%" } as CSSProperties} />
      <span className="ds-sq" style={{ "--l": "40%" } as CSSProperties} />
      <div className="ds-mv-voile" />
      <div className="ds-mv-fen" role="dialog" aria-modal="true" aria-label={D.fenetre} tabIndex={-1}>
        <span className="ds-libelle-14">{D.fenetre}</span>
        <button type="button" className="ds-mv-fen-x" aria-label={D.fermer} data-mv="fenetre-fermer"><Ic n="xmark" /></button>
      </div>
    </div>
  ),
  retrait: () => (
    <div className="ds-mv-cartes">
      {D.cartes.map((c) => (
        <div key={c} className="ds-mv-carte-v"><span className="ds-corps-16">{c}</span><button type="button" className="ds-bouton" data-mv="valider">{D.valider}</button></div>
      ))}
    </div>
  ),
  interrupteur: () => (
    <button type="button" className="ds-mv-inter" role="switch" aria-checked="false" data-mv="inter"><span>{D.apprendre}</span><b><i /></b></button>
  ),
  menu: () => (
    <div className="ds-mv-zone-menu" tabIndex={0} data-mv-menu="" aria-label={D.zoneMenu} role="group">
      <span className="ds-libelle-14">{D.zoneMenu}</span>
      <div className="ds-mv-menu" role="menu" aria-label={D.zoneMenu} hidden>{D.menu.map((m) => <button key={m} type="button" role="menuitem" tabIndex={-1}>{m}</button>)}</div>
    </div>
  ),
  encours: () => (
    <div className="ds-mv-ligne-tache" aria-busy="true" data-mv-continu="">
      <span className="ds-corps-16">{D.tache}</span>
      <span className="ds-mv-traits" aria-hidden="true"><i /><i /><i /></span>
      <button type="button" className="ds-bouton second" data-mv="tache">{D.arreter}</button>
    </div>
  ),
};

/* Les commandes de chaque démonstration, à droite de la scène. */
const COMMANDES: Partial<Record<Demo, () => ReactNode>> = {
  entree: Rejouer, titre: Rejouer, media: Rejouer, ouverture: Rejouer, perspective: Rejouer, atouts: Rejouer, integrations: Rejouer, retrait: Rejouer,
  panneau: () => <Puce act="etat:panneau">{D.entrerSortir}</Puce>,
  graphite: () => <Puce act="etat:graphite">{D.allumer}</Puce>,
  defile: () => <Puce act="arret">{D.arreter}</Puce>,
  message: () => <button type="button" className="ds-bouton second" data-mv="recevoir">{D.recevoir}</button>,
  fiche: () => <Puce act="etat:fiche">{D.fiche}</Puce>,
  fenetre: () => <button type="button" className="ds-bouton second" data-mv="fenetre-ouvrir">{D.ouvrir}</button>,
};

function Jetons({ g }: { g?: string }) {
  const noms = g ? JETONS[g] : undefined;
  if (!noms) return <p className="ds-note-13 ds-texte-2">{MV.aucun}</p>;
  return (
    <dl className="ds-mv-jetons">
      {noms.map((n) => (
        <div key={n}><dt className="ds-note-13">{n}</dt><dd className="ds-note-13 ds-texte-2 ds-num" data-mv-val={n} /></div>
      ))}
    </dl>
  );
}

function FicheMv({ f }: { f: Fiche }) {
  const Scene = f.demo ? DEMOS[f.demo] : null;
  const Cmd = f.demo ? COMMANDES[f.demo] : undefined;
  return (
    <article className="ds-mv-fiche-c" id={`mv-${f.id}`}>
      <div className="ds-mv-info">
        <h4 className="ds-offre-18">{f.nom}</h4>
        <Jetons g={f.g} />
        <dl className="ds-mv-regles">
          {f.quand ? <div><dt className="ds-note-13 ds-texte-2">{MV.quand}</dt><dd className="ds-corps-15">{f.quand}</dd></div> : null}
          {f.eviter ? <div><dt className="ds-note-13 ds-texte-2">{MV.eviter}</dt><dd className="ds-corps-15">{f.eviter}</dd></div> : null}
          <div><dt className="ds-note-13 ds-texte-2">{MV.reduit}</dt><dd className="ds-corps-15">{f.reduit}</dd></div>
        </dl>
      </div>
      {Scene ? (
        <div className="ds-mv-demo" data-demo={f.demo}>
          <div className="ds-mv-scene">{Scene()}</div>
          {Cmd ? <div className="ds-mv-cmd">{Cmd()}</div> : null}
        </div>
      ) : null}
    </article>
  );
}

export function Mouvement() {
  return (
    <div className="ds-mv" data-mv-racine="">
      <div className="ds-mv-reglages">
        <Puce act="lent">{MV.lent}</Puce>
        <Puce act="reduit">{MV.reduit}</Puce>
      </div>
      {MV.profils.map((p) => (
        <div key={p.id} className="ds-mv-profil">
          <h3 className="ds-sous ds-offre-18" id={p.id}>
            {p.nom}{"propose" in p && p.propose ? <span className="ds-etiquette">{DS.propose}</span> : null}
          </h3>
          <div className="ds-mv-fiches">{p.fiches.map((f) => <FicheMv key={f.id} f={f} />)}</div>
          {p.id === "mv-logiciel" ? (
            <article className="ds-mv-fiche-c">
              <div className="ds-mv-info">
                <h4 className="ds-offre-18">{MV.immobile.nom}</h4>
                <ul className="ds-mv-immobile">{MV.immobile.liste.map((l) => <li key={l} className="ds-corps-15">{l}</li>)}</ul>
              </div>
            </article>
          ) : null}
        </div>
      ))}
    </div>
  );
}
