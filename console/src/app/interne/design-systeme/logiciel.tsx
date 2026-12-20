// Les quatre pièces du logiciel (spécification, section 6), reprises du wireframe A + C en rôles neutres : barre des
// agents, bulles, fiche, fenêtre. Textes de pièce du wireframe ; tout texte de message est « [à fournir] ».
import { Ic, type NomIcone } from "./icones";
import { Logo } from "./pieces";
import { Etat } from "./planches";
import { AF } from "./textes";
import { DS } from "./textes-page";

const L = DS.logiciel;
const E = DS.etats;

function Barre() {
  return (
    <div className="ds-cadre-l ds-l-barre">
      <div className="ds-l-tete">
        <Logo p="l-b-" className="ds-l-logo" />
        <button type="button" className="ds-l-ic" aria-label={L.chercher}><Ic n="magnifying-glass" /></button>
        <button type="button" className="ds-l-ic" aria-label={L.nouvelAgent}><Ic n="plus" /></button>
        <button type="button" className="ds-l-ic" aria-label={L.rabattre}><Ic n="angles-left" /></button>
      </div>
      <div className="ds-l-racs">
        {L.raccourcis.map(([ic, t]) => <button type="button" className="ds-l-rac" key={t}><Ic n={ic} />{t}</button>)}
      </div>
      <button type="button" className="ds-l-tuile" aria-current="page">
        <span className="ds-l-pl" aria-hidden="true" />
        <span className="ds-l-tx"><b>{L.clone}</b><span>{AF}</span></span>
      </button>
      <div className="ds-l-liste-w">
        <div className="ds-l-liste" data-defile="">
          {L.agents.map(([n, m, t]) => <Ligne key={n} n={n} m={m} t={t} />)}
          <div className="ds-l-dossier"><Ic n="chevron-right" />{L.archives}</div>
        </div>
        <span className="ds-pouce" aria-hidden="true" />
      </div>
      <button type="button" className="ds-l-moi">
        <b aria-hidden="true" />{AF}<Ic n="gear" />
        <span className="ds-cache">{L.reglages}</span>
      </button>
    </div>
  );
}

function Ligne({ n, m, t, cls, on }: { n: string; m: string; t: string; cls?: string; on?: boolean }) {
  return (
    <button type="button" className={cls ? `ds-l-ligne ${cls}` : "ds-l-ligne"} aria-current={on ? "page" : undefined}>
      <span className={`ds-l-pl ds-pl-${t}`} aria-hidden="true" />
      <span className="ds-l-tx"><span className="ds-l-n">{n}</span><span>{m}</span></span>
    </button>
  );
}

function Bulles() {
  return (
    <>
      {L.teintes.map((t) => (
        <Etat key={t} l={t} scene="sur-fond"><div className="ds-l-fil"><div className={`ds-l-bulle ${t}`}>{AF}</div></div></Etat>
      ))}
      <Etat l={E.avecPrenom} scene="sur-fond">
        <div className="ds-l-fil"><div className="ds-l-av"><i aria-hidden="true" /><div className="ds-l-bulle violet"><span className="ds-l-nom">{L.agents[0][0]}</span>{AF}</div></div></div>
      </Etat>
      <Etat l={E.personne} scene="sur-fond"><div className="ds-l-fil"><div className="ds-l-moi-msg">{AF}</div></div></Etat>
      <Etat l={E.question} scene="sur-fond">
        <div className="ds-l-fil">
          <div className="ds-l-bulle bleu">{AF}<div className="ds-l-rep">
            <button type="button" className="ds-puce">{AF}</button><button type="button" className="ds-puce">{AF}</button>
          </div></div>
        </div>
      </Etat>
    </>
  );
}

function Fiche() {
  return (
    <div className="ds-cadre-l ds-l-fiche">
      <div className="ds-l-f-haut"><b aria-hidden="true" /></div>
      {L.fiche_lignes.map(([ic, t, v], k) => {
        if (ic === "sep") return <div className="ds-l-sep" key={k} />;
        return (
          <div className="ds-l-f-l" key={t}>
            <Ic n={ic as NomIcone} />{t}
            {v === "coul" ? (
              <span className="ds-l-coul">
                {L.teintes.map((c) => <button key={c} type="button" aria-label={c} aria-pressed={c === "violet"}><i className={`ds-sw-${c}`} /></button>)}
              </span>
            ) : v ? <span className="ds-l-v">{v === "chev" ? null : v}<Ic n="chevron-right" /></span> : null}
          </div>
        );
      })}
      <div className="ds-l-docs">
        <span className="ds-l-docs-t">{L.documents}</span>
        <div className="ds-l-cherche"><Ic n="magnifying-glass" />{L.chercher}</div>
        <button type="button" className="ds-puce">{L.quiLaDonne}<Ic n="chevron-down" /></button>
        <div className="ds-l-liste-w">
          <div className="ds-l-liste" data-defile="">
            {[1, 2, 3].map((k) => (
              <div className="ds-l-doc" key={k}><i aria-hidden="true">{L.pdf}</i><span><b>{AF}</b><span>{AF}</span></span></div>
            ))}
          </div>
          <span className="ds-pouce" aria-hidden="true" />
        </div>
      </div>
    </div>
  );
}

function Fenetre() {
  const sp = (n: string) => <div className="ds-l-sp" key={n}><i aria-hidden="true" /><b>{n}</b></div>;
  return (
    <div className="ds-cadre-fen" data-fen="">
      <div className="ds-cadre ds-l-fen-cadre" style={{ width: 1440, height: 900 }}>
        <div className="ds-l-voile">
          <div className="ds-l-fenetre">
            <div className="ds-l-fen-t"><h4>{L.nouvelAgent}</h4><button type="button" className="ds-l-rond" aria-label={L.fermer}><Ic n="xmark" /></button></div>
            <div className="ds-l-fen-r"><div className="ds-l-cherche"><Ic n="magnifying-glass" />{L.chercherMetier}</div></div>
            <div className="ds-l-cat-w">
              <div className="ds-l-cat" data-defile="">
                <span className="ds-l-sous">{L.pourVous}</span>
                <div className="ds-l-grille">{L.pourVousNoms.map(sp)}</div>
                <span className="ds-l-sous">{L.tous}</span>
                <div className="ds-l-grille">{L.tousNoms.map(sp)}</div>
              </div>
              <span className="ds-pouce" aria-hidden="true" />
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}

export function Logiciel() {
  const [m] = L.agents;
  return (
    <>
      <h3 className="ds-sous ds-offre-18">{L.barre}</h3>
      <div className="ds-logiciel">
        <Barre />
        <div className="ds-matrice ds-l-etats">
          <Etat l={E.ligneRepos} scene="sur-carte"><Ligne n={m[0]} m={m[1]} t={m[2]} /></Etat>
          <Etat l={E.ligneChoisie} force scene="sur-carte"><Ligne n={m[0]} m={m[1]} t={m[2]} on /></Etat>
          <Etat l={E.ligneFocus} force scene="sur-carte"><Ligne n={m[0]} m={m[1]} t={m[2]} cls="focus" /></Etat>
          <Etat l={E.racRepos} scene="sur-carte"><button type="button" className="ds-l-rac"><Ic n="list-check" />{L.raccourcis[0][1]}</button></Etat>
          <Etat l={E.racChoisi} force scene="sur-carte"><button type="button" className="ds-l-rac" aria-current="page"><Ic n="list-check" />{L.raccourcis[0][1]}</button></Etat>
        </div>
      </div>
      <h3 className="ds-sous ds-offre-18">{L.bulle}</h3>
      <div className="ds-matrice large"><Bulles /></div>
      <h3 className="ds-sous ds-offre-18">{L.fiche}</h3>
      <div className="ds-logiciel"><Fiche /></div>
      <h3 className="ds-sous ds-offre-18">{L.fenetre}</h3>
      <Fenetre />
      <h3 className="ds-sous ds-offre-18">{L.horsEchelle}</h3>
      <div className="ds-table ds-hors">
        <div className="ds-rangee ds-note-13 ds-texte-2">{L.colonnesHors.map((c) => <span key={c}>{c}</span>)}</div>
        {L.hors.map(([a, b, c]) => <div className="ds-rangee ds-libelle-14" key={a}><span>{a}</span><span>{b}</span><span>{c}</span></div>)}
      </div>
    </>
  );
}
