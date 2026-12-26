// Les planches des composants (spécification, section 5) : chaque composant dans chaque état que la pré-production dessine.
// Un état forcé par une classe est inerte, pour que la souris ne le défasse pas ; le repos reste vivant.
import type { ReactNode } from "react";
import { Etapes, Pied } from "./ecrans";
import { Bascule, Case, Champ, Dictee, Fourn, Mascotte, Mvt, Oauth, Offre, Outil, Pays, PucePlus, Recherche } from "./pieces";
import { af, PP, T } from "./textes";
import { DS } from "./textes-page";

function Planche({ id, titre, classe, large, children }: { id: string; titre: string; classe: string; large?: boolean; children: ReactNode }) {
  return (
    <section className="ds-planche" id={id} aria-labelledby={`${id}-t`}>
      <header className="ds-planche-tete">
        <h3 className="ds-offre-18" id={`${id}-t`}>{titre}</h3>
        <code className="ds-note-13">{classe}</code>
      </header>
      <div className={large ? "ds-matrice large" : "ds-matrice"}>{children}</div>
    </section>
  );
}

export function Etat({ l, children, force, scene = "", double }: { l: string; children: ReactNode; force?: boolean; scene?: string; double?: boolean }) {
  return (
    <figure className={double ? "ds-etat double" : "ds-etat"}>
      <figcaption className="ds-note-13">{l}</figcaption>
      <div className={scene ? `ds-scene ${scene}` : "ds-scene"} inert={force}>{children}</div>
    </figure>
  );
}

const E = DS.etats;
const RDV = "Accepter un rendez-vous";
const MSG = "Messages";

export function Planches() {
  const p = (k: string) => `c-${k}-`;
  const code = (cls: string, val?: string) => (
    <label className="ds-ch"><span className="ds-lib">{T.codeRecu}</span>
      <input className={`ds-champ code ds-code-22${cls}`} inputMode="numeric" autoComplete="one-time-code" defaultValue={val}
        aria-invalid={val ? true : undefined} aria-describedby={val ? "c-code-err" : undefined} />
    </label>
  );
  const pied = { pied: [T.changerAdresse, 0, T.verifier] as [string, 0, string], renvoyer: true };
  return (
    <div className="ds-planches">
      <Planche id="c-bouton" titre={DS.planches.bouton} classe=".ds-bouton">
        <Etat l={E.repos}><button type="button" className="ds-bouton">{T.continuer}</button></Etat>
        <Etat l={E.survol} force><button type="button" className="ds-bouton survol">{T.continuer}</button></Etat>
        <Etat l={E.focus} force><button type="button" className="ds-bouton focus">{T.continuer}</button></Etat>
        <Etat l={E.appuye} force><button type="button" className="ds-bouton appuye">{T.continuer}</button></Etat>
        <Etat l={E.eteint} force><button type="button" className="ds-bouton" aria-disabled="true">{T.continuer}</button></Etat>
        <Etat l={E.chargement} force>
          <button type="button" className="ds-bouton charge" aria-busy="true"><span className="ds-texte">{T.continuer}</span><Mvt /></button>
        </Etat>
        <Etat l={E.erreur} force><button type="button" className="ds-bouton erreur">{T.continuer}</button></Etat>
      </Planche>

      <Planche id="c-second" titre={DS.planches.second} classe=".ds-bouton.second" large>
        <Etat l={E.repos}><Oauth p={p("s0")} /></Etat>
        <Etat l={E.survol} force><div className="ds-fourn"><button type="button" className="ds-bouton second survol"><Fourn n="google" p={p("s1")} />Google</button></div></Etat>
        <Etat l={E.focus} force><div className="ds-fourn"><button type="button" className="ds-bouton second focus"><Fourn n="google" p={p("s2")} />Google</button></div></Etat>
        <Etat l={E.appuye} force><div className="ds-fourn"><button type="button" className="ds-bouton second appuye"><Fourn n="google" p={p("s3")} />Google</button></div></Etat>
        <Etat l={E.chargement} force><Oauth p={p("s4")} charge="google" /></Etat>
        <Etat l={E.erreur} force><Oauth p={p("s5")} err="google" msg={T.connexionImpossible} /></Etat>
      </Planche>

      <Planche id="c-lien" titre={DS.planches.lien} classe=".ds-lien">
        <Etat l={E.repos}><button type="button" className="ds-lien">{T.deja}</button></Etat>
        <Etat l={E.survol} force><button type="button" className="ds-lien survol">{T.deja}</button></Etat>
        <Etat l={E.focus} force><button type="button" className="ds-lien focus">{T.deja}</button></Etat>
      </Planche>

      <Planche id="c-champ" titre={DS.planches.champ} classe=".ds-champ" large>
        <Etat l={E.repos}><div className="ds-colonne"><Champ lib={T.prenom} p={p("ch1")} ac="given-name" /></div></Etat>
        <Etat l={E.focus} force><div className="ds-colonne"><Champ lib={T.prenom} p={p("ch2")} cls="focus" /></div></Etat>
        <Etat l={E.rempli} force><div className="ds-colonne"><Champ lib={T.prenom} p={p("ch3")} val={af("saisie")} /></div></Etat>
        <Etat l={E.erreur} force><div className="ds-colonne ds-erreur-champ"><Champ lib={T.mdp} p={p("ch4")} type="password" val="123456" err={T.mdpCourt} /></div></Etat>
        <Etat l={E.rechercheRepos}><Recherche /></Etat>
        <Etat l={E.rechercheFocus} force><Recherche cls="focus" /></Etat>
        <Etat l={E.rechercheRemplie} force><Recherche saisie={af("saisie")} /></Etat>
        <Etat l={E.codeRepos}>{code("")}</Etat>
        <Etat l={E.codeFocus} force>{code(" focus")}</Etat>
        <Etat l={E.codeErreur} force>
          <div className="ds-colonne ds-erreur-champ">{code(" erreur vide-txt", af("code saisi"))}<p className="ds-msg-err" id="c-code-err">{T.codeFaux}</p></div>
        </Etat>
      </Planche>

      <Planche id="c-dictee" titre={DS.planches.dictee} classe=".ds-dictee" large>
        <Etat l={E.pret}><Dictee /></Etat>
        <Etat l={E.focus} force><Dictee cls="focus" /></Etat>
        <Etat l={E.ecoute} force><Dictee v="ecoute" /></Etat>
        <Etat l={E.transcription} force><Dictee v="transcription" /></Etat>
        <Etat l={E.corrige} force><Dictee v="corrige" /></Etat>
        <Etat l={E.microRefuse} force><Dictee v="refuse" /></Etat>
        <Etat l={E.microFocus} force><Dictee fxMicro="focus" /></Etat>
        <Etat l={E.microAppuye} force><Dictee fxMicro="appuye" /></Etat>
      </Planche>

      <Planche id="c-case" titre={DS.planches.case} classe=".ds-case">
        <Etat l={E.repos}><Case>{RDV}</Case></Etat>
        <Etat l={E.focus} force><Case cls="focus">{RDV}</Case></Etat>
        <Etat l={E.cochee} force><Case on>{RDV}</Case></Etat>
        <Etat l={E.fixe} force><Case on fixe>{"Envoyer un message"}</Case></Etat>
        <Etat l={E.avecLien}><Case>{PP.conditions[0]}<a href="#" data-lien="">{PP.conditions[1]}</a></Case></Etat>
      </Planche>

      <Planche id="c-puce" titre={DS.planches.puce} classe=".ds-puce">
        <Etat l={E.repos}><button type="button" className="ds-puce" aria-pressed="false" data-bascule="">{MSG}</button></Etat>
        <Etat l={E.focus} force><button type="button" className="ds-puce focus">{MSG}</button></Etat>
        <Etat l={E.choisie} force><button type="button" className="ds-puce" aria-pressed="true">{MSG}</button></Etat>
        <Etat l={E.plus}><PucePlus t={T.autreRegle} /></Etat>
      </Planche>

      <Planche id="c-bascule" titre={DS.planches.bascule} classe=".ds-bascule">
        <Etat l={E.auMois}><Bascule /></Etat>
        <Etat l={E.aLAnnee} force><Bascule annee /></Etat>
        <Etat l={E.survol} force><Bascule fx={[1, "survol"]} /></Etat>
        <Etat l={E.focus} force><Bascule fx={[0, "focus"]} /></Etat>
        <Etat l={E.avecOffert} double>
          <div className="ds-essai-tete">
            <Bascule />
            <span className="ds-offert-w"><span className="ds-offert">{T.deuxMois}</span><span className="ds-etiquette">{DS.propose}</span></span>
          </div>
        </Etat>
      </Planche>

      <Planche id="c-pays" titre={DS.planches.pays} classe=".ds-pays" large>
        <Etat l={E.fermee}><Pays p={p("p0")} ferme /></Etat>
        <Etat l={E.ouverte}><Pays p={p("p1")} /></Etat>
        <Etat l={E.boutonOuvertFocus} force><Pays p={p("p2")} fxBouton="focus" /></Etat>
        <Etat l={E.rechercheFocus} force><Pays p={p("p3")} fxCherche="focus" /></Etat>
        <Etat l={E.optionSurvolee} force><Pays p={p("p4")} survol={0} /></Etat>
        <Etat l={E.optionActive} force><Pays p={p("p5")} actif={0} /></Etat>
        <Etat l={E.optionChoisie} force><Pays p={p("p6")} choisi={0} /></Etat>
        <Etat l={E.aucunResultat} force><Pays p={p("p7")} vide={af("saisie")} /></Etat>
      </Planche>

      <Planche id="c-outil" titre={DS.planches.outil} classe=".ds-outil">
        <Etat l={E.repos}><div className="ds-outil-scene"><Outil n="WhatsApp" lg="whatsapp" p={p("o1")} /></div></Etat>
        <Etat l={E.survol} force><div className="ds-outil-scene"><Outil n="WhatsApp" lg="whatsapp" p={p("o2")} cls="survol" /></div></Etat>
        <Etat l={E.focus} force><div className="ds-outil-scene"><Outil n="WhatsApp" lg="whatsapp" p={p("o3")} cls="focus" /></div></Etat>
        <Etat l={E.choisie} force><div className="ds-outil-scene"><Outil n="HubSpot" lg="hubspot" p={p("o4")} on /></div></Etat>
        <Etat l={E.aucunResultat} force><div className="ds-vide-scene"><p className="ds-vide-res">{T.aucunResultat}</p></div></Etat>
      </Planche>

      <Planche id="c-mascotte" titre={DS.planches.mascotte} classe=".ds-mascotte">
        <Etat l={E.repos}><div className="ds-masc-scene" role="radiogroup" aria-label={T.choisirClone} data-radio=""><Mascotte m="Nilo" /></div></Etat>
        <Etat l={E.survol} force><div className="ds-masc-scene"><Mascotte m="Nilo" cls="survol" /></div></Etat>
        <Etat l={E.focus} force><div className="ds-masc-scene"><Mascotte m="Nilo" cls="focus" /></div></Etat>
        <Etat l={E.choisie} force><div className="ds-masc-scene"><Mascotte m="Nilo" on /></div></Etat>
      </Planche>

      <Planche id="c-offre" titre={DS.planches.offre} classe=".ds-offre" large>
        <Etat l={E.repos} force><Offre i={0} p={p("of1")} /></Etat>
        <Etat l={E.choisie} force><Offre i={1} p={p("of2")} on /></Etat>
        <Etat l={E.focus} force><Offre i={0} p={p("of3")} cls="focus" /></Etat>
      </Planche>

      <Planche id="c-etapes" titre={DS.planches.etapes} classe=".ds-etapes">
        <Etat l={E.etapesSurvolFocus} force scene="sur-rose" double><Etapes s={{ i: 5, survol: 2, focus: 0 }} /></Etat>
        <Etat l={E.etapesPassees} force scene="sur-rose" double><Etapes s={{ i: 6, passees: [2, 3] }} /></Etat>
      </Planche>

      <Planche id="c-pied" titre={DS.planches.pied} classe=".ds-pied.renvoi" large>
        <Etat l="1440" force scene="nue"><div className="ds-carte-ob ds-pied-scene"><Pied s={pied} /></div></Etat>
        <Etat l="390" force scene="nue"><div className="ds-tel ds-pied-scene-390"><div className="ds-carte-ob"><Pied s={pied} /></div></div></Etat>
      </Planche>

      <Planche id="c-etiquette" titre={DS.planches.etiquette} classe=".ds-etiquette">
        <Etat l={E.repos}><span className="ds-etiquette">{DS.propose}</span></Etat>
      </Planche>
    </div>
  );
}
